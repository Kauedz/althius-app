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

export type PublicDatasetInFlight = { id: string; dataset: string; period: string };

export type PublicDatasetAction =
  | { type: "idle" }
  | { type: "cnpj-extras"; stage: "all" | "partners"; month: string; importId?: string }
  | { type: "pgfn"; importId?: string }
  | { type: "city-geo"; importId?: string }
  | { type: "cep-geo"; importId?: string };

/**
 * Picks the next public-dataset step. When natureza jurídica is already loaded but
 * sócios are missing (or an extras run is still open), resume partners only so the
 * Empresas files are not read again.
 */
export function nextPublicDatasetAction(state: {
  natures: number;
  partners: number;
  debts: number;
  geos: number;
  ceps: number;
  lastMonth: string | null;
  inFlight: PublicDatasetInFlight[];
}): PublicDatasetAction {
  const extrasOpen = state.inFlight.find((row) => row.dataset === "cnpj-extras");
  const monthOf = (row: PublicDatasetInFlight | undefined, fallback: string) =>
    row?.period && row.period !== "pending" ? row.period : fallback;

  if (state.lastMonth && state.natures > 0 && (state.partners === 0 || extrasOpen)) {
    return {
      type: "cnpj-extras",
      stage: "partners",
      month: monthOf(extrasOpen, state.lastMonth),
      importId: extrasOpen?.id,
    };
  }
  if (state.lastMonth && state.natures === 0) {
    return {
      type: "cnpj-extras",
      stage: "all",
      month: monthOf(extrasOpen, state.lastMonth),
      importId: extrasOpen?.id,
    };
  }
  if (state.debts === 0) {
    const open = state.inFlight.find((row) => row.dataset === "pgfn");
    return { type: "pgfn", importId: open?.id };
  }
  if (state.geos === 0) {
    const open = state.inFlight.find((row) => row.dataset === "city-geo");
    return { type: "city-geo", importId: open?.id };
  }
  if (state.ceps === 0) {
    const open = state.inFlight.find((row) => row.dataset === "cep-geo");
    return { type: "cep-geo", importId: open?.id };
  }
  return { type: "idle" };
}

/**
 * Loads the public datasets the monthly establishment import skips, once, in the background:
 * natureza jurídica, sócios, PGFN debts, Simples annex prefixes, municipality coordinates, and CEP centroids.
 * Each dataset is started at most once while another import of it is running in this process.
 * A leftover unfinished row after a crash or permission failure is resumed, not skipped.
 */
export function createPublicDatasetLoader(deps: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
}): () => Promise<void> {
  const log = (message: string) => getLogger().info(`company base: ${message}`);
  let running = false;
  const started = new Set<string>();

  return async () => {
    if (running) return;
    running = true;
    try {
      await upsertSimplesAnnexPrefixes(deps.prisma, [...SIMPLES_ANNEX_PREFIXES]);
      const [{ natures }, { partners }, { debts }, { geos }, { ceps }, last, inFlight] =
        await Promise.all([
          deps.prisma.cnpjLegalNature.count().then((natures) => ({ natures })),
          deps.prisma.cnpjPartner.count().then((partners) => ({ partners })),
          deps.prisma.pgfnDebt.count().then((debts) => ({ debts })),
          deps.prisma.cnpjCityGeo.count().then((geos) => ({ geos })),
          deps.prisma.cepGeo.count().then((ceps) => ({ ceps })),
          latestFinishedCnpjImport(deps.prisma),
          deps.prisma.publicDatasetImport.findMany({
            where: { finishedAt: null },
            select: { id: true, dataset: true, period: true },
          }),
        ]);
      const action = nextPublicDatasetAction({
        natures,
        partners,
        debts,
        geos,
        ceps,
        lastMonth: last?.month ?? null,
        inFlight,
      });
      if (action.type === "idle") return;
      if (started.has(action.type)) return;

      if (action.type === "cnpj-extras") {
        const startedId =
          action.importId ?? (await startPublicDatasetImport(deps.prisma, "cnpj-extras", action.month));
        started.add("cnpj-extras");
        if (action.stage === "partners") {
          log(`resuming sócios of ${action.month} (natureza jurídica already loaded)`);
        } else {
          log(`importing natureza jurídica and sócios of ${action.month}`);
        }
        void importCnpjExtras({
          month: action.month,
          stage: action.stage,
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
              startedId,
              (action.stage === "partners" ? natures : result.legalNatures) + result.partners,
              `${action.stage === "partners" ? natures : result.legalNatures} natures, ${result.partners} partners`,
            ),
          )
          .then(() => log(`cnpj extras of ${action.month} imported`))
          .catch((error: unknown) => getLogger().error("cnpj extras import failed", error))
          .finally(() => started.delete("cnpj-extras"));
        return;
      }

      if (action.type === "pgfn") {
        const startedId =
          action.importId ?? (await startPublicDatasetImport(deps.prisma, "pgfn", "pending"));
        started.add("pgfn");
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
            finishPublicDatasetImport(deps.prisma, startedId, result.rows, result.period).then(
              () => result,
            ),
          )
          .then((result) => log(`PGFN ${result.period}: ${result.rows} inscriptions`))
          .catch((error: unknown) => getLogger().error("PGFN import failed", error))
          .finally(() => started.delete("pgfn"));
        return;
      }

      if (action.type === "city-geo") {
        started.add("city-geo");
        log("importing municipality coordinates");
        void importCnpjCityGeo({
          prisma: deps.prisma,
          fetcher: deps.fetcher,
          log,
        })
          .catch((error: unknown) => getLogger().error("city geo import failed", error))
          .finally(() => started.delete("city-geo"));
        return;
      }

      const startedId =
        action.importId ?? (await startPublicDatasetImport(deps.prisma, "cep-geo", CEP_GEO_PERIOD));
      started.add("cep-geo");
      log("importing CEP centroids");
      void importCepGeo({
        fetcher: deps.fetcher,
        log,
        writes: { upsert: (rows) => upsertCepGeo(deps.prisma, rows) },
      })
        .then((result) =>
          finishPublicDatasetImport(deps.prisma, startedId, result.rows, result.period),
        )
        .then(() => log("CEP centroids imported"))
        .catch((error: unknown) => getLogger().error("CEP geo import failed", error))
        .finally(() => started.delete("cep-geo"));
    } finally {
      running = false;
    }
  };
}
