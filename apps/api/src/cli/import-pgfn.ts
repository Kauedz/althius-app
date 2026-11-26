/**
 * Imports the latest (or a named) quarter of PGFN dívida ativa, aggregated by CNPJ.
 *
 *   pnpm --filter @althius/api pgfn:import
 *   pnpm --filter @althius/api pgfn:import -- --folder 2026_trimestre_03
 */
import { parseArgs } from "node:util";
import { importPgfnDebts } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import {
  addPgfnDebts,
  createDb,
  finishPublicDatasetImport,
  startPublicDatasetImport,
  truncatePgfnDebts,
} from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: { folder: { type: "string" } },
  allowPositionals: true,
});
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const id = await startPublicDatasetImport(prisma, "pgfn", values.folder ?? "pending");
  const started = Date.now();
  const result = await importPgfnDebts({
    folder: values.folder,
    log: (message) => process.stdout.write(`${message}\n`),
    writes: {
      truncate: () => truncatePgfnDebts(prisma),
      add: (rows) => addPgfnDebts(prisma, rows),
    },
  });
  await finishPublicDatasetImport(prisma, id, result.rows, result.period);
  const minutes = Math.round((Date.now() - started) / 60_000);
  process.stdout.write(
    `${result.period}: ${result.rows.toLocaleString("pt-BR")} inscriptions in ${minutes} min\n`,
  );
} finally {
  await prisma.$disconnect();
  await pool.end();
}
