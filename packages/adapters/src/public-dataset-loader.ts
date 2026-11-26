import { SIMPLES_ANNEX_PREFIXES } from "@althius/contracts";
import {
  addPgfnDebts,
  finishPublicDatasetImport,
  insertCnpjPartners,
  latestFinishedCnpjImport,
  type PrismaClient,
  startPublicDatasetImport,
  truncateCnpjPartners,
  truncatePgfnDebts,
  upsertCnpjLegalNatures,
  upsertCnpjNatureCodes,
  upsertCnpjPartnerQualifications,
  upsertSimplesAnnexPrefixes,
  upsertCepGeo,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { importCnpjExtras } from "./cnpj-extras-import.js";
import { importPgfnDebts } from "./pgfn-import.js";
import { importCnpjCityGeo } from "./city-geo-import.js";
import { CEP_GEO_PERIOD, importCepGeo } from "./cep-geo-import.js";

/**
 * Loads the public datasets the monthly establishment import skips, once, in the background:
 * natureza jurídica, sócios, PGFN debts, Simples annex prefixes, municipality coordinates, and CEP centroids.
 * Each dataset is started at most once while another import of it is running.
 */
export function createPublicDatasetLoader(deps: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
}): () => Promise<void> {
  const log = (message: string) => getLogger().info(`company base: ${message}`);
  let running = false;

  return async () => {
    if (running) return;
    running = true;
    try {
      await upsertSimplesAnnexPrefixes(deps.prisma, [...SIMPLES_ANNEX_PREFIXES]);
      const [{ natures }, { debts }, { geos }, { ceps }, last, inFlight] = await Promise.all([
        deps.prisma.cnpjLegalNature.count().then((natures) => ({ natures })),
        deps.prisma.pgfnDebt.count().then((debts) => ({ debts })),
        deps.prisma.cnpjCityGeo.count().then((geos) => ({ geos })),
        deps.prisma.cepGeo.count().then((ceps) => ({ ceps })),
        latestFinishedCnpjImport(deps.prisma),
        deps.prisma.publicDatasetImport.findMany({
          where: { finishedAt: null, startedAt: { gt: new Date(Date.now() - 12 * 60 * 60 * 1000) } },
          select: { dataset: true },
        }),
      ]);
      const runningDatasets = new Set(inFlight.map((row) => row.dataset));
      if (runningDatasets.size > 0) return;
      if (natures === 0 && last) {
        const started = await startPublicDatasetImport(deps.prisma, "cnpj-extras", last.month);
        log(`importing natureza jurídica and sócios of ${last.month}`);
        void importCnpjExtras({
          month: last.month,
          fetcher: deps.fetcher,
          log,
          writes: {
            truncatePartners: () => truncateCnpjPartners(deps.prisma),
            natures: (rows) => upsertCnpjNatureCodes(deps.prisma, rows),
            qualifications: (rows) => upsertCnpjPartnerQualifications(deps.prisma, rows),
            legalNatures: (rows) => upsertCnpjLegalNatures(deps.prisma, rows),
            partners: (rows) => insertCnpjPartners(deps.prisma, rows),
          },
        })
          .then((result) =>
            finishPublicDatasetImport(
              deps.prisma,
              started,
              result.legalNatures + result.partners,
              `${result.legalNatures} natures, ${result.partners} partners`,
            ),
          )
          .then(() => log(`cnpj extras of ${last.month} imported`))
          .catch((error: unknown) => getLogger().error("cnpj extras import failed", error));
        return;
      }
      if (debts === 0) {
        const started = await startPublicDatasetImport(deps.prisma, "pgfn", "pending");
        log("importing PGFN dívida ativa");
        void importPgfnDebts({
          fetcher: deps.fetcher,
          log,
          writes: {
            truncate: () => truncatePgfnDebts(deps.prisma),
            add: (rows) => addPgfnDebts(deps.prisma, rows),
          },
        })
          .then((result) =>
            finishPublicDatasetImport(deps.prisma, started, result.rows, result.period).then(
              () => result,
            ),
          )
          .then((result) => log(`PGFN ${result.period}: ${result.rows} inscriptions`))
          .catch((error: unknown) => getLogger().error("PGFN import failed", error));
        return;
      }
      if (geos === 0) {
        log("importing municipality coordinates");
        void importCnpjCityGeo({
          prisma: deps.prisma,
          fetcher: deps.fetcher,
          log,
        }).catch((error: unknown) => getLogger().error("city geo import failed", error));
        return;
      }
      if (ceps === 0) {
        const started = await startPublicDatasetImport(deps.prisma, "cep-geo", CEP_GEO_PERIOD);
        log("importing CEP centroids");
        void importCepGeo({
          fetcher: deps.fetcher,
          log,
          writes: { upsert: (rows) => upsertCepGeo(deps.prisma, rows) },
        })
          .then((result) =>
            finishPublicDatasetImport(deps.prisma, started, result.rows, result.period),
          )
          .then(() => log("CEP centroids imported"))
          .catch((error: unknown) => getLogger().error("CEP geo import failed", error));
      }
    } finally {
      running = false;
    }
  };
}
