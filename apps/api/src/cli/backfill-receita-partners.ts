/**
 * Copies Receita partners onto existing accounts added before Descoberta copied partners. Safe to run more than once
 * (people already on the account, matched by folded name, are skipped). Run only after `cnpj_partners` finishes
 * loading.
 *
 *   node dist/cli/backfill-receita-partners.js [spaceId]
 *   node dist/cli/backfill-receita-partners.js --dry-run [spaceId]
 */
import { parseArgs } from "node:util";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { backfillReceitaPartners, createDb, runAsSystem } from "@althius/db";

loadRootEnv();

const { values, positionals } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
  },
  allowPositionals: true,
});

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const spaceId = positionals[0];
  const dryRun = values["dry-run"];
  // Every space's accounts: row security hides them from a login with no space unless run as the system.
  const result = await runAsSystem("copy Receita partners onto existing accounts", () =>
    backfillReceitaPartners(prisma, {
      ...(spaceId ? { spaceId } : {}),
      ...(dryRun ? { dryRun: true } : {}),
    }),
  );
  const label = dryRun ? "receita partners backfill (dry-run)" : "receita partners backfill";
  process.stdout.write(
    `${label}: ${result.scanned} accounts with a CNPJ, ${result.updatedAccounts} updated, ${result.partnersAdded} partner(s) added\n`,
  );
} finally {
  await prisma.$disconnect();
  await pool.end();
}
