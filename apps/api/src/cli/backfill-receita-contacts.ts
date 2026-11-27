/**
 * Copies the Receita phone onto accounts added before Descoberta copied it: into the company's own contact fields,
 * source "receita", appended without replacing a phone already there. Safe to run more than once.
 *
 *   node dist/cli/backfill-receita-contacts.js [spaceId]
 */
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { backfillReceitaPhones, createDb } from "@althius/db";

loadRootEnv();

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const spaceId = process.argv[2];
  const result = await backfillReceitaPhones(prisma, spaceId ? { spaceId } : {});
  process.stdout.write(
    `receita backfill: ${result.scanned} accounts with a CNPJ, ${result.updated} got the Receita phone\n`,
  );
} finally {
  await prisma.$disconnect();
  await pool.end();
}
