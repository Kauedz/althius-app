#!/usr/bin/env node
// Prepara o Matrix local do Althius: segredos, configuração do Synapse e das pontes.
// Idempotente: pode rodar de novo sem trocar segredos já criados. Pré-requisito: a imagem de cada ponte
// (./build-bridge.sh) e as configurações geradas uma vez (veja README.md, passos 1 e 2).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DATA = process.env.ALTHIUS_MATRIX_DATA ?? "C:/althius-matrix-data";
const SERVER_NAME = "althius.local";
/** Uma ponte por mensageiro: o nome do serviço no compose, a porta dela e o banco no Postgres. */
const BRIDGES = [
  { name: "whatsapp", database: "mautrix_whatsapp" },
  { name: "linkedin", database: "mautrix_linkedin" },
];
const secretsPath = join(DATA, "secrets.json");

const secrets = existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, "utf8")) : {};
secrets.postgresPassword ??= randomBytes(18).toString("hex");
secrets.provisioningSecret ??= randomBytes(24).toString("hex");
// O próprio Althius é um appservice do Synapse: age como cada usuário seu e recebe os eventos sem consultar.
secrets.asToken ??= randomBytes(32).toString("hex");
secrets.hsToken ??= randomBytes(32).toString("hex");
writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
// O compose lê estas variáveis: docker compose --env-file <DATA>/.env up -d
writeFileSync(
  join(DATA, ".env"),
  `MATRIX_POSTGRES_PASSWORD=${secrets.postgresPassword}\nALTHIUS_MATRIX_DATA=${DATA}\n`,
);

/** Troca a primeira ocorrência de um trecho exato (texto ou expressão); já aplicado (ou ausente) não é erro. */
function patch(path, edits) {
  let text = readFileSync(path, "utf8");
  for (const [from, to] of edits) {
    if (text.includes(to)) continue;
    const found = typeof from === "string" ? text.includes(from) : from.test(text);
    if (found) text = text.replace(from, () => to);
  }
  writeFileSync(path, text);
}

const pgUri = (database) =>
  `postgres://matrix:${secrets.postgresPassword}@postgres/${database}?sslmode=disable`;

const homeserver = join(DATA, "synapse", "homeserver.yaml");
patch(homeserver, [
  [
    "database:\n  name: sqlite3\n  args:\n    database: /data/homeserver.db",
    `database:\n  name: psycopg2\n  args:\n    user: matrix\n    password: "${secrets.postgresPassword}"\n    database: synapse\n    host: postgres\n    cp_min: 2\n    cp_max: 5`,
  ],
]);

// URL por onde o Synapse, dentro do Docker, alcança a API do Althius rodando no PC.
const apiUrl = process.env.ALTHIUS_API_URL_FOR_MATRIX ?? "http://host.docker.internal:3100";
writeFileSync(
  join(DATA, "synapse", "althius-registration.yaml"),
  `id: althius
url: ${apiUrl}
as_token: ${secrets.asToken}
hs_token: ${secrets.hsToken}
sender_localpart: althius_bot
rate_limited: false
namespaces:
  users:
    - regex: ^@althius_.*:${SERVER_NAME.replaceAll(".", "\\.")}$
      exclusive: true
`,
);

const registrations = ["althius"];
for (const { name, database } of BRIDGES) {
  const config = join(DATA, name, "config.yaml");
  if (!existsSync(config)) continue;
  // A porta que a própria ponte trouxe no config padrão é a dela.
  const port = /address: http:\/\/localhost:(\d+)/.exec(readFileSync(config, "utf8"))?.[1];
  patch(config, [
    ["uri: postgres://user:password@host/database?sslmode=disable", `uri: ${pgUri(database)}`],
    ["address: http://example.localhost:8008", "address: http://synapse:8008"],
    ["domain: example.com", `domain: ${SERVER_NAME}`],
    ...(port ? [[`address: http://localhost:${port}`, `address: http://${name}:${port}`]] : []),
    ["hostname: 127.0.0.1", "hostname: 0.0.0.0"],
    // How the account shows in the phone's linked devices (WhatsApp only; other bridges lack these keys).
    ["os_name: Mautrix-WhatsApp bridge", "os_name: Althius"],
    ["browser_name: unknown", "browser_name: chrome"],
    ["shared_secret: generate", `shared_secret: ${secrets.provisioningSecret}`],
    ['"example.com": user', `"${SERVER_NAME}": user`],
    ['"@admin:example.com": admin', `"@admin:${SERVER_NAME}": admin`],
  ]);
  const registration = join(DATA, name, "registration.yaml");
  if (!existsSync(registration)) continue;
  copyFileSync(registration, join(DATA, "synapse", `${name}-registration.yaml`));
  registrations.push(name);
  // A ponte lê do próprio config os tokens que o registro acabou de gerar.
  const token = (field) =>
    readFileSync(registration, "utf8").match(new RegExp(`^${field}: (.+)$`, "m"))?.[1];
  patch(config, [
    [
      'as_token: "This value is generated when generating the registration"',
      `as_token: ${token("as_token")}`,
    ],
    [
      'hs_token: "This value is generated when generating the registration"',
      `hs_token: ${token("hs_token")}`,
    ],
  ]);
}

// O Synapse lista os registros que aceita; cada um é o de uma ponte ou o do próprio Althius.
const listed = registrations.map((name) => `  - /data/${name}-registration.yaml`).join("\n");
const current = readFileSync(homeserver, "utf8");
writeFileSync(
  homeserver,
  /^app_service_config_files:\n(?: {2}- .*\n?)*/m.test(current)
    ? current.replace(
        /^app_service_config_files:\n(?: {2}- .*\n?)*/m,
        () => `app_service_config_files:\n${listed}\n`,
      )
    : `${current}\napp_service_config_files:\n${listed}\n`,
);
// O Synapse roda com outro usuário e precisa conseguir ler os registros.
execFileSync(
  "docker",
  [
    "run",
    "--rm",
    "-v",
    `${join(DATA, "synapse")}:/d`,
    "postgres:16-alpine",
    "chmod",
    "644",
    ...registrations.map((name) => `/d/${name}-registration.yaml`),
  ],
  { env: { ...process.env, MSYS_NO_PATHCONV: "1" } },
);
console.log(
  `Registros: ${registrations.join(", ")}. Suba com: docker compose --env-file ${DATA}/.env up -d`,
);
