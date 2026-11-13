/**
 * Imports the Federal Revenue's open CNPJ data into the database, for Discovery to search by CNAE.
 *
 *   pnpm --filter @althius/api cnpj:import                    # the latest month, all of Brazil
 *   pnpm --filter @althius/api cnpj:import -- --states RS,SP  # only these states
 *   pnpm --filter @althius/api cnpj:import -- --month 2026-10
 *   pnpm --filter @althius/api cnpj:import -- --start-at Estabelecimentos9.zip  # finish one that stopped
 *
 * It downloads about 7 GB and writes the active establishments, and a complete import then removes the ones the month no
 * longer lists. The worker runs it by itself when a newer month is published (cnpj-updater.ts); run it by hand for the
 * first import, or to choose a month or the states.
 */
import { parseArgs } from "node:util";
import { importCnpjBase } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import {
  createDb,
  finishCnpjImport,
  startCnpjImport,
  sweepCnpjBase,
  updateCnpjSimples,
  upsertCnpjCities,
  upsertCnpjCompanies,
  upsertCnpjEstablishments,
} from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    month: { type: "string" },
    states: { type: "string" },
    "start-at": { type: "string" },
  },
  allowPositionals: true,
});
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (values.month && !/^\d{4}-\d{2}$/.test(values.month)) throw new Error("--month is yyyy-mm");

const { prisma, pool } = createDb(url);
try {
  const started = Date.now();
  const result = await importCnpjBase({
    month: values.month,
    states: values.states?.split(","),
    startAt: values["start-at"],
    log: (message) => process.stdout.write(`${message}\n`),
    writes: {
      start: (month, states) => startCnpjImport(prisma, month, states),
      finish: (id, rows) => finishCnpjImport(prisma, id, rows),
      cities: (rows) => upsertCnpjCities(prisma, rows),
      establishments: (rows) => upsertCnpjEstablishments(prisma, rows),
      companies: (rows) => upsertCnpjCompanies(prisma, rows),
      simples: (rows) => updateCnpjSimples(prisma, rows),
      sweep: (id) => sweepCnpjBase(prisma, id),
    },
  });
  const minutes = Math.round((Date.now() - started) / 60_000);
  process.stdout.write(
    `${result.month}: ${result.establishments.toLocaleString("pt-BR")} active establishments in ${minutes} min\n`,
  );
} finally {
  await prisma.$disconnect();
  await pool.end();
}
