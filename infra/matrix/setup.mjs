#!/usr/bin/env node
// Instala o Matrix local do Althius num computador: o servidor, as pontes dos mensageiros, os segredos e as variáveis do
// .env. Idempotente: pode rodar de novo a qualquer momento sem trocar segredos, conexões nem dados já existentes.
// Uso: pnpm matrix:setup   (precisa do Docker aberto)
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRIDGES,
  dataDir,
  imageOf,
  matrixEnv,
  patchLinkedinBridgeSource,
  publishedImageOf,
  setEnvLines,
} from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const SERVER_NAME = "althius.local";
// No servidor (ALTHIUS_MATRIX_MODE=server ou --server) tudo fica ao lado da pilha de produção, na rede do Docker.
const SERVER = process.env.ALTHIUS_MATRIX_MODE === "server" || process.argv.includes("--server");
const DATA =
  SERVER && !process.env.ALTHIUS_MATRIX_DATA?.trim()
    ? "/srv/althius-matrix"
    : dataDir(process.env, existsSync);
const COMPOSE = [
  "compose",
  "--env-file",
  join(DATA, ".env"),
  "-f",
  join(HERE, SERVER ? "docker-compose.server.yml" : "docker-compose.yml"),
];
const say = (text) => console.log(`[matrix] ${text}`);

/** Roda o docker; sem `capture` a saída aparece na tela. Devolve o código de saída. */
function docker(args, { capture = false } = {}) {
  const run = spawnSync("docker", args, {
    stdio: capture ? "pipe" : "inherit",
    encoding: "utf8",
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });
  return { code: run.status ?? 1, out: `${run.stdout ?? ""}${run.stderr ?? ""}` };
}

function fail(message) {
  console.error(`[matrix] ${message}`);
  process.exit(1);
}

// 1. O Docker precisa estar aberto.
if (docker(["info"], { capture: true }).code !== 0) {
  fail("O Docker não respondeu. Instale o Docker Desktop, abra-o e rode de novo.");
}
say(`Dados e segredos em ${DATA} (fora do repositório).`);
for (const dir of ["synapse", ...BRIDGES.map((bridge) => bridge.name), "src"]) {
  mkdirSync(join(DATA, dir), { recursive: true });
}

// 2. Segredos: criados uma vez e reaproveitados.
const secretsPath = join(DATA, "secrets.json");
const secrets = existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, "utf8")) : {};
secrets.postgresPassword ??= randomBytes(18).toString("hex");
secrets.provisioningSecret ??= randomBytes(24).toString("hex");
// O próprio Althius é um appservice do Synapse: age como cada usuário seu e recebe os eventos sem consultar.
secrets.asToken ??= randomBytes(32).toString("hex");
secrets.hsToken ??= randomBytes(32).toString("hex");
writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
// O compose lê estas variáveis.
writeFileSync(
  join(DATA, ".env"),
  `MATRIX_POSTGRES_PASSWORD=${secrets.postgresPassword}\nALTHIUS_MATRIX_DATA=${DATA}\n`,
);

// 3. As imagens das pontes: a que já existe, a publicada pela mautrix, ou construída do código dela.
for (const bridge of BRIDGES) {
  const image = imageOf(bridge.name);
  const source = join(DATA, "src", bridge.name);
  if (docker(["image", "inspect", image], { capture: true }).code === 0) {
    if (
      bridge.name === "linkedin" &&
      existsSync(source) &&
      patchLinkedinBridgeSource(source, { readFileSync, writeFileSync })
    ) {
      say("Ponte linkedin: atualizando a imagem local.");
      if (docker(["build", "-t", image, source]).code !== 0) {
        fail("A construção da ponte linkedin falhou.");
      }
    } else {
      say(`Ponte ${bridge.name}: imagem já existe.`);
    }
    continue;
  }
  if (bridge.name !== "linkedin") {
    say(`Ponte ${bridge.name}: procurando a imagem pronta...`);
    const published = publishedImageOf(bridge.name);
    if (docker(["pull", published], { capture: true }).code === 0) {
      docker(["tag", published, image]);
      say(`Ponte ${bridge.name}: imagem baixada.`);
      continue;
    }
  }
  say(
    `Ponte ${bridge.name}: imagem pronta indisponível; construindo do código (leva alguns minutos).`,
  );
  rmSync(source, { recursive: true, force: true });
  // Sem conversão de finais de linha: um CRLF nos scripts da ponte quebra a imagem.
  const clone = spawnSync(
    "git",
    ["-c", "core.autocrlf=false", "clone", "--depth", "1", bridge.repository, source],
    { stdio: "inherit" },
  );
  if (clone.status !== 0) fail(`Não consegui baixar ${bridge.repository}. Verifique a internet.`);
  if (bridge.name === "linkedin") {
    patchLinkedinBridgeSource(source, { readFileSync, writeFileSync });
  }
  if (docker(["build", "-t", image, source]).code !== 0) {
    fail(
      `A construção da ponte ${bridge.name} falhou. Se faltou memória, feche programas e rode de novo.`,
    );
  }
}

// 4. Configuração do Synapse.
const homeserver = join(DATA, "synapse", "homeserver.yaml");
if (!existsSync(homeserver)) {
  say("Gerando a configuração do Synapse.");
  const generated = docker([
    "run",
    "--rm",
    "-v",
    `${join(DATA, "synapse")}:/data`,
    "-e",
    `SYNAPSE_SERVER_NAME=${SERVER_NAME}`,
    "-e",
    "SYNAPSE_REPORT_STATS=no",
    "matrixdotorg/synapse:latest",
    "generate",
  ]);
  if (generated.code !== 0 || !existsSync(homeserver))
    fail("Não consegui gerar a configuração do Synapse.");
}

/** Troca a primeira ocorrência de um trecho exato (texto ou expressão); já aplicado ou ausente não é erro. */
let changed = false;
function patch(path, edits) {
  let text = readFileSync(path, "utf8");
  const before = text;
  for (const [from, to] of edits) {
    if (text.includes(to)) continue;
    const found = typeof from === "string" ? text.includes(from) : from.test(text);
    if (found) text = text.replace(from, () => to);
  }
  if (text !== before) {
    writeFileSync(path, text);
    changed = true;
  }
}

const pgUri = (database) =>
  `postgres://matrix:${secrets.postgresPassword}@postgres/${database}?sslmode=disable`;

// URL por onde o Synapse, dentro do Docker, alcança a API do Althius: rodando no computador, ou em contêiner (servidor).
const apiUrl =
  process.env.ALTHIUS_API_URL_FOR_MATRIX ??
  (SERVER ? `http://api:${process.env.API_PORT ?? 3100}` : "http://host.docker.internal:3100");
const althiusRegistration = `id: althius
url: ${apiUrl}
as_token: ${secrets.asToken}
hs_token: ${secrets.hsToken}
sender_localpart: althius_bot
rate_limited: false
namespaces:
  users:
    - regex: ^@althius_.*:${SERVER_NAME.replaceAll(".", "\\.")}$
      exclusive: true
`;
const althiusPath = join(DATA, "synapse", "althius-registration.yaml");
if (!existsSync(althiusPath) || readFileSync(althiusPath, "utf8") !== althiusRegistration) {
  writeFileSync(althiusPath, althiusRegistration);
  changed = true;
}

patch(homeserver, [
  [
    "database:\n  name: sqlite3\n  args:\n    database: /data/homeserver.db",
    `database:\n  name: psycopg2\n  args:\n    user: matrix\n    password: "${secrets.postgresPassword}"\n    database: synapse\n    host: postgres\n    cp_min: 2\n    cp_max: 5`,
  ],
]);

// 5. Configuração de cada ponte e o registro dela no Synapse.
const bridges = [];
const registrations = ["althius"];
for (const { name, database } of BRIDGES) {
  const config = join(DATA, name, "config.yaml");
  const registration = join(DATA, name, "registration.yaml");
  if (!existsSync(config)) {
    say(`Ponte ${name}: gerando a configuração.`);
    docker(["run", "--rm", "-v", `${join(DATA, name)}:/data`, imageOf(name)], { capture: true });
    if (!existsSync(config)) fail(`Não consegui gerar a configuração da ponte ${name}.`);
  }
  // A porta que a própria ponte trouxe no config padrão é a dela.
  // Antes e depois de a configuração ser ajustada: `localhost` no padrão, o nome do serviço depois.
  const port = new RegExp(`address: http://(?:localhost|${name}):(\\d+)`).exec(
    readFileSync(config, "utf8"),
  )?.[1];
  if (!port) fail(`Não achei a porta da ponte ${name} na configuração.`);
  bridges.push({ name, port });
  const edits = [
    ["uri: postgres://user:password@host/database?sslmode=disable", `uri: ${pgUri(database)}`],
    ["address: http://example.localhost:8008", "address: http://synapse:8008"],
    ["domain: example.com", `domain: ${SERVER_NAME}`],
    [`address: http://localhost:${port}`, `address: http://${name}:${port}`],
    ["hostname: 127.0.0.1", "hostname: 0.0.0.0"],
    ["shared_secret: generate", `shared_secret: ${secrets.provisioningSecret}`],
    ['"example.com": user', `"${SERVER_NAME}": user`],
    ['"@admin:example.com": admin', `"@admin:${SERVER_NAME}": admin`],
    // Como a conta aparece nos aparelhos conectados do celular (só o WhatsApp tem estas chaves).
    ["os_name: Mautrix-WhatsApp bridge", "os_name: Althius"],
    ["browser_name: unknown", "browser_name: chrome"],
    // A conversa que a pessoa começa no WhatsApp chega com um id interno, não com o número: com o telefone no perfil,
    // o Althius liga essa conversa ao contato certo.
    ["phone_numbers_in_profile: false", "phone_numbers_in_profile: true"],
  ];
  patch(config, edits);
  if (!existsSync(registration)) {
    say(`Ponte ${name}: gerando o registro.`);
    docker(["run", "--rm", "-v", `${join(DATA, name)}:/data`, imageOf(name)], { capture: true });
    if (!existsSync(registration)) fail(`Não consegui gerar o registro da ponte ${name}.`);
  }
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

// O Synapse lista os registros que aceita.
const listed = registrations.map((name) => `  - /data/${name}-registration.yaml`).join("\n");
const current = readFileSync(homeserver, "utf8");
const listPattern = /^app_service_config_files:\n(?: {2}- .*\n?)*/m;
const withList = listPattern.test(current)
  ? current.replace(listPattern, () => `app_service_config_files:\n${listed}\n`)
  : `${current}\napp_service_config_files:\n${listed}\n`;
if (withList !== current) {
  writeFileSync(homeserver, withList);
  changed = true;
}
// O Synapse roda com outro usuário e precisa conseguir ler os registros.
docker(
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
  { capture: true },
);

// 6. As variáveis que o Althius lê, no .env do repositório.
const vars = matrixEnv({
  secrets,
  serverName: SERVER_NAME,
  bridges,
  hosts: SERVER ? "service" : "loopback",
});
const envPath = process.env.ALTHIUS_ENV_FILE ?? join(REPO, ".env");
if (existsSync(envPath)) {
  const before = readFileSync(envPath, "utf8");
  const after = setEnvLines(before, vars);
  if (after !== before) writeFileSync(envPath, after);
  say("Variáveis MATRIX_* gravadas no .env.");
} else {
  say("Não achei o .env do repositório. Copie o .env.example para .env e junte estas linhas:");
  console.log(
    Object.entries(vars)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
  );
}

// 7. Subir tudo e esperar o Synapse.
say("Subindo Postgres, Synapse e as pontes.");
if (docker([...COMPOSE, "up", "-d"]).code !== 0)
  fail("O docker compose não subiu. Veja a mensagem acima.");
if (changed) docker([...COMPOSE, "restart", "synapse"], { capture: true });
let ready = false;
for (let attempt = 0; attempt < 40 && !ready; attempt += 1) {
  ready = await fetch("http://127.0.0.1:8008/_matrix/client/versions", {
    signal: AbortSignal.timeout(3000),
  })
    .then((response) => response.ok)
    .catch(() => false);
  if (!ready) await new Promise((done) => setTimeout(done, 5000));
}
if (!ready) {
  fail(
    "O Synapse não respondeu a tempo. Veja: docker compose logs synapse (com o --env-file acima).",
  );
}
say(
  SERVER
    ? "Pronto. Reinicie a API e o worker (docker compose up -d --no-deps api worker) para enxergarem o Matrix. WhatsApp e LinkedIn se conectam na tela de Sequências."
    : "Pronto. Reinicie o `pnpm dev` para o Althius enxergar o Matrix. WhatsApp e LinkedIn se conectam na tela de Sequências.",
);
