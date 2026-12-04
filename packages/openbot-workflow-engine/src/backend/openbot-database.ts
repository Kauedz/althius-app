// Copiado do OpenBot: src/backend/openbot-database.ts (somente a interface `connection` que os armazenamentos de
// workflow usam). No Althius a conexão é um SQLite em memória (node:sqlite) carregado do Postgres por espaço antes de
// cada passo do motor e gravado de volta depois (adaptador em ./althius/), para o motor continuar síncrono e literal.
import type { DatabaseSync } from "node:sqlite";

export interface OpenBotDatabase {
  readonly connection: DatabaseSync;
}
