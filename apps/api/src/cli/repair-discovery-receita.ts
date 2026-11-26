/**
 * Restores Descobrir rows that were wrongly moved to "Para revisar" after a Receita match
 * was dropped from the stored profile. Does not charge credits again.
 *
 *   pnpm --filter @althius/api cnpj:repair-receita
 *   pnpm --filter @althius/api cnpj:repair-receita -- --space <spaceId>
 */
import { parseArgs } from "node:util";
import { repairReceitaReviewCandidates } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { createDb, runAsSystem } from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: { space: { type: "string" } },
  allowPositionals: true,
});
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const { prisma, pool } = createDb(url);
try {
  const changed = await runAsSystem("repair wrongly reviewed Receita matches", () =>
    repairReceitaReviewCandidates(prisma, {
      ...(values.space ? { spaceId: values.space } : {}),
    }),
  );
  process.stdout.write(`restored ${changed} companies to Qualificadas\n`);
} finally {
  await prisma.$disconnect();
  await pool.end();
}
