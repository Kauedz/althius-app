#!/usr/bin/env node
// Prepara o Matrix local do Althius: segredos, configuração do Synapse e da ponte do WhatsApp.
// Idempotente: pode rodar de novo sem trocar segredos já criados. Pré-requisito: a imagem da ponte
// (./build-bridge.sh) e as configurações geradas uma vez (veja README.md, passos 1 e 2).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DATA = process.env.ALTHIUS_MATRIX_DATA ?? "C:/althius-matrix-data";
const SERVER_NAME = "althius.local";
const secretsPath = join(DATA, "secrets.json");

const secrets = existsSync(secretsPath)
  ? JSON.parse(readFileSync(secretsPath, "utf8"))
  : {};
secrets.postgresPassword ??= randomBytes(18).toString("hex");
secrets.provisioningSecret ??= randomBytes(24).toString("hex");
// O próprio Althius é um appservice do Synapse: age como cada usuário seu e recebe os eventos sem consultar.
secrets.asToken ??= randomBytes(32).toString("hex");
secrets.hsToken ??= randomBytes(32).toString("hex");
writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
// O compose lê estas variáveis: docker compose --env-file <DATA>/.env up -d
writeFileSync(join(DATA, ".env"), `MATRIX_POSTGRES_PASSWORD=${secrets.postgresPassword}\nALTHIUS_MATRIX_DATA=${DATA}\n`);

/** Troca a primeira ocorrência de um trecho exato; já aplicado (ou ausente) não é erro. */
function patch(path, edits) {
  let text = readFileSync(path, "utf8");
  for (const [from, to] of edits) {
    if (text.includes(to) || !text.includes(from)) continue;
    text = text.replace(from, () => to);
  }
  writeFileSync(path, text);
}

const pgUri = (database) =>
  `postgres://matrix:${secrets.postgresPassword}@postgres/${database}?sslmode=disable`;

patch(join(DATA, "whatsapp", "config.yaml"), [
  ["uri: postgres://user:password@host/database?sslmode=disable", `uri: ${pgUri("mautrix_whatsapp")}`],
  ["address: http://example.localhost:8008", "address: http://synapse:8008"],
  ["domain: example.com", `domain: ${SERVER_NAME}`],
  ["address: http://localhost:29318", "address: http://whatsapp:29318"],
  ["hostname: 127.0.0.1", "hostname: 0.0.0.0"],
  ["shared_secret: generate", `shared_secret: ${secrets.provisioningSecret}`],
  ['"example.com": user', `"${SERVER_NAME}": user`],
  ['"@admin:example.com": admin', `"@admin:${SERVER_NAME}": admin`],
]);

const homeserver = join(DATA, "synapse", "homeserver.yaml");
patch(homeserver, [
  [
    "database:\n  name: sqlite3\n  args:\n    database: /data/homeserver.db",
    `database:\n  name: psycopg2\n  args:\n    user: matrix\n    password: "${secrets.postgresPassword}"\n    database: synapse\n    host: postgres\n    cp_min: 2\n    cp_max: 5`,
  ],
]);
if (!readFileSync(homeserver, "utf8").includes("app_service_config_files")) {
  writeFileSync(
    homeserver,
    `${readFileSync(homeserver, "utf8")}\napp_service_config_files:\n  - /data/whatsapp-registration.yaml\n`,
  );
}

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
patch(homeserver, [
  [
    "  - /data/whatsapp-registration.yaml\n",
    "  - /data/whatsapp-registration.yaml\n  - /data/althius-registration.yaml\n",
  ],
]);

const registration = join(DATA, "whatsapp", "registration.yaml");
if (existsSync(registration)) {
  copyFileSync(registration, join(DATA, "synapse", "whatsapp-registration.yaml"));
  // O Synapse roda com outro usuário e precisa conseguir ler o registro.
  execFileSync("docker", ["run", "--rm", "-v", `${join(DATA, "synapse")}:/d`, "postgres:16-alpine", "chmod", "644", "/d/whatsapp-registration.yaml", "/d/althius-registration.yaml"], { env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  // A ponte lê do próprio config os tokens que o registro acabou de gerar.
  const token = (name) => readFileSync(registration, "utf8").match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
  patch(join(DATA, "whatsapp", "config.yaml"), [
    ['as_token: "This value is generated when generating the registration"', `as_token: ${token("as_token")}`],
    ['hs_token: "This value is generated when generating the registration"', `hs_token: ${token("hs_token")}`],
  ]);
}
console.log(
  existsSync(registration)
    ? "Pronto. Suba com: docker compose --env-file C:/althius-matrix-data/.env up -d"
    : "Configurações ajustadas. Rode a ponte uma vez para gerar registration.yaml e depois este script de novo.",
);
