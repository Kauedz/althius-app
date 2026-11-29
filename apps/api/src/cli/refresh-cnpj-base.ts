/**
 * Checks the Federal Revenue's official CNPJ share for a newer month or a mid-month
 * republish, and starts an import when needed. Also reports rows from ALTHIUS_CNPJ_DAILY_URL
 * when that optional daily JSON source is configured.
 *
 *   pnpm --filter @althius/api cnpj:refresh
 *
 * Installed on the VPS as a systemd timer (`infra/systemd/althius-cnpj-refresh.timer`)
 * so nova-empresa-aberta can pick up a new dump the day it appears. The official dump is
 * monthly; there is no official national daily file.
 */
import { createCnpjBaseUpdater, fetchDailyCnpjRows } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { createDb } from "@althius/db";

loadRootEnv();

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const update = createCnpjBaseUpdater({ prisma });
  await update({ force: true, wait: true });
  const daily = await fetchDailyCnpjRows({});
  if (daily.length > 0) {
    process.stdout.write(
      `daily source listed ${daily.length.toLocaleString("pt-BR")} new CNPJs (ALTHIUS_CNPJ_DAILY_URL)\n`,
    );
  } else {
    process.stdout.write("no daily CNPJ JSON source configured (ALTHIUS_CNPJ_DAILY_URL)\n");
  }
  process.stdout.write("cnpj refresh check finished\n");
} finally {
  await prisma.$disconnect();
  await pool.end();
}
