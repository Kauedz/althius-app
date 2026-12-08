/**
 * Imports natureza jurídica and sócios from the same Receita month already in the base.
 *
 *   pnpm --filter @althius/api cnpj:import-extras
 *   pnpm --filter @althius/api cnpj:import-extras -- --month 2026-11
 */
import { parseArgs } from "node:util";
import { importCnpjExtras } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import {
  createDb,
  finishPublicDatasetImport,
  insertCnpjPartners,
  latestFinishedCnpjImport,
  startPublicDatasetImport,
  truncateCnpjPartners,
  upsertCnpjLegalNatures,
  upsertCnpjNatureCodes,
  upsertCnpjPartnerQualifications,
} from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: { month: { type: "string" } },
  allowPositionals: true,
});
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const month = values.month ?? (await latestFinishedCnpjImport(prisma))?.month;
  if (!month)
    throw new Error("No finished CNPJ import to take the month from; pass --month yyyy-mm.");
  const id = await startPublicDatasetImport(prisma, "cnpj-extras", month);
  const started = Date.now();
  const result = await importCnpjExtras({
    month,
    log: (message) => process.stdout.write(`${message}\n`),
    writes: {
      truncatePartners: () => truncateCnpjPartners(prisma),
      natures: (rows) => upsertCnpjNatureCodes(prisma, rows),
      qualifications: (rows) => upsertCnpjPartnerQualifications(prisma, rows),
      legalNatures: (rows) => upsertCnpjLegalNatures(prisma, rows),
      partners: (rows) => insertCnpjPartners(prisma, rows),
    },
  });
  await finishPublicDatasetImport(
    prisma,
    id,
    result.legalNatures + result.partners,
    `${result.legalNatures} natures, ${result.partners} partners`,
  );
  const minutes = Math.round((Date.now() - started) / 60_000);
  process.stdout.write(
    `${month}: ${result.legalNatures.toLocaleString("pt-BR")} natures, ${result.partners.toLocaleString("pt-BR")} partners in ${minutes} min\n`,
  );
} finally {
  await prisma.$disconnect();
  await pool.end();
}
