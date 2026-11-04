// Pedaços puros do `pnpm matrix:setup`, separados para serem testados sem Docker.
import { homedir } from "node:os";
import { join } from "node:path";

/** Uma ponte por mensageiro: o nome do serviço no compose, o banco no Postgres e o repositório do código. */
export const BRIDGES = [
  {
    name: "whatsapp",
    database: "mautrix_whatsapp",
    repository: "https://github.com/mautrix/whatsapp.git",
  },
  {
    name: "linkedin",
    database: "mautrix_linkedin",
    repository: "https://github.com/mautrix/linkedin.git",
  },
];

/** O nome da imagem local de uma ponte, o mesmo que o compose usa. */
export const imageOf = (name) => `althius-mautrix-${name}:local`;

/** O registro onde a mautrix publica a imagem pronta; nem sempre é alcançável, e então se constrói do código. */
export const publishedImageOf = (name) => `dock.mau.fi/mautrix/${name}:latest`;

const slashes = (path) => path.replaceAll("\\", "/");

/**
 * Onde ficam os dados e os segredos do Matrix, fora do repositório: o que a pessoa escolheu em ALTHIUS_MATRIX_DATA;
 * senão a pasta que versões antigas já usavam, se existir (para não abandonar dados); senão uma pasta própria no
 * diretório da pessoa, que existe em qualquer sistema.
 */
export function dataDir(env, exists, home = homedir()) {
  const chosen = env.ALTHIUS_MATRIX_DATA?.trim();
  if (chosen) return slashes(chosen);
  const legacy = "C:/althius-matrix-data";
  if (exists(legacy)) return legacy;
  return slashes(join(home, ".althius", "matrix"));
}

/**
 * Põe as variáveis num texto no formato do .env: troca o valor das que já existem e acrescenta as que faltam, sem
 * mexer no resto. Devolve o texto novo.
 */
export function setEnvLines(text, vars) {
  const lines = text === "" ? [] : text.split("\n");
  const pending = new Map(Object.entries(vars));
  const next = lines.map((line) => {
    const key = /^([A-Z0-9_]+)=/.exec(line)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key);
      pending.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  if (pending.size > 0) {
    if (next.length > 0 && next.at(-1) !== "") next.push("");
    if (!next.includes("# Matrix local (infra/matrix): WhatsApp e LinkedIn pelas pontes mautrix")) {
      next.push("# Matrix local (infra/matrix): WhatsApp e LinkedIn pelas pontes mautrix");
    }
    for (const [key, value] of pending) next.push(`${key}=${value}`);
    next.push("");
  }
  return next.join("\n");
}

/** As variáveis que o Althius lê para falar com o Matrix. */
export function matrixEnv({ secrets, serverName, bridges }) {
  const vars = {
    MATRIX_HOMESERVER_URL: "http://127.0.0.1:8008",
    MATRIX_SERVER_NAME: serverName,
    MATRIX_AS_TOKEN: secrets.asToken,
    MATRIX_HS_TOKEN: secrets.hsToken,
  };
  for (const { name, port } of bridges) {
    const key = `MATRIX_BRIDGE_${name.toUpperCase()}`;
    vars[`${key}_URL`] = `http://127.0.0.1:${port}`;
    vars[`${key}_SECRET`] = secrets.provisioningSecret;
  }
  return vars;
}
