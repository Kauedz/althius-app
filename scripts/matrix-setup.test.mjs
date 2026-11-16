import assert from "node:assert/strict";
import { test } from "node:test";
import { BRIDGES, dataDir, imageOf, matrixEnv, setEnvLines } from "../infra/matrix/lib.mjs";

test("a pasta de dados é a escolhida, a antiga se existir, ou uma no diretório da pessoa", () => {
  assert.equal(
    dataDir({ ALTHIUS_MATRIX_DATA: "D:\\dados\\matrix" }, () => true, "/home/ana"),
    "D:/dados/matrix",
  );
  assert.equal(
    dataDir({}, (path) => path === "C:/althius-matrix-data", "/home/ana"),
    "C:/althius-matrix-data",
  );
  assert.equal(
    dataDir({}, () => false, "/home/ana"),
    "/home/ana/.althius/matrix",
  );
  assert.equal(
    dataDir({ ALTHIUS_MATRIX_DATA: "  " }, () => false, "/home/ana"),
    "/home/ana/.althius/matrix",
  );
});

test("as variáveis são trocadas onde já existem e acrescentadas onde faltam, sem tocar no resto", () => {
  const before = "DATABASE_URL=postgres://x\nMATRIX_AS_TOKEN=velho\nOUTRA=1\n";
  const after = setEnvLines(before, { MATRIX_AS_TOKEN: "novo", MATRIX_HS_TOKEN: "hs" });
  assert.match(after, /^DATABASE_URL=postgres:\/\/x$/m);
  assert.match(after, /^OUTRA=1$/m);
  assert.match(after, /^MATRIX_AS_TOKEN=novo$/m);
  assert.match(after, /^MATRIX_HS_TOKEN=hs$/m);
  assert.doesNotMatch(after, /velho/);
  assert.equal(after.match(/MATRIX_AS_TOKEN/g).length, 1);
});

test("rodar de novo com os mesmos valores não muda o arquivo", () => {
  const vars = { MATRIX_AS_TOKEN: "a", MATRIX_HS_TOKEN: "b" };
  const once = setEnvLines("DATABASE_URL=x\n", vars);
  assert.equal(setEnvLines(once, vars), once);
});

test("um .env vazio recebe só as variáveis do Matrix", () => {
  const out = setEnvLines("", { MATRIX_AS_TOKEN: "a" });
  assert.match(out, /^MATRIX_AS_TOKEN=a$/m);
  assert.doesNotMatch(out, /DATABASE_URL/);
});

test("o Althius recebe o endereço, os tokens e o segredo de cada ponte", () => {
  const vars = matrixEnv({
    secrets: { asToken: "as", hsToken: "hs", provisioningSecret: "ps" },
    serverName: "althius.local",
    bridges: [
      { name: "whatsapp", port: "29318" },
      { name: "linkedin", port: "29341" },
    ],
  });
  assert.deepEqual(vars, {
    MATRIX_HOMESERVER_URL: "http://127.0.0.1:8008",
    MATRIX_SERVER_NAME: "althius.local",
    MATRIX_AS_TOKEN: "as",
    MATRIX_HS_TOKEN: "hs",
    MATRIX_BRIDGE_WHATSAPP_URL: "http://127.0.0.1:29318",
    MATRIX_BRIDGE_WHATSAPP_SECRET: "ps",
    MATRIX_BRIDGE_LINKEDIN_URL: "http://127.0.0.1:29341",
    MATRIX_BRIDGE_LINKEDIN_SECRET: "ps",
  });
});

test("cada ponte tem imagem local, banco e repositório próprios", () => {
  assert.deepEqual(
    BRIDGES.map((bridge) => bridge.name),
    ["whatsapp", "linkedin"],
  );
  assert.equal(imageOf("whatsapp"), "althius-mautrix-whatsapp:local");
  for (const bridge of BRIDGES) {
    assert.match(bridge.repository, /^https:\/\/github\.com\/mautrix\//);
    assert.match(bridge.database, /^mautrix_/);
  }
});

test("no servidor o Althius alcança o Matrix pelo nome dos serviços na rede do Docker", () => {
  const vars = matrixEnv({
    secrets: { asToken: "as", hsToken: "hs", provisioningSecret: "ps" },
    serverName: "althius.local",
    bridges: [
      { name: "whatsapp", port: "29318" },
      { name: "linkedin", port: "29341" },
    ],
    hosts: "service",
  });
  assert.equal(vars.MATRIX_HOMESERVER_URL, "http://synapse:8008");
  assert.equal(vars.MATRIX_BRIDGE_WHATSAPP_URL, "http://whatsapp:29318");
  assert.equal(vars.MATRIX_BRIDGE_LINKEDIN_URL, "http://linkedin:29341");
  assert.equal(vars.MATRIX_BRIDGE_WHATSAPP_SECRET, "ps");
});
