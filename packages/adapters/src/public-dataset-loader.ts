import { SIMPLES_ANNEX_PREFIXES } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  addPgfnDebts,
  cnpjImportRunning,
  finishPublicDatasetImport,
  insertCnpjPartners,
  insertCnpjPartnersWithProgress,
  latestFinishedCnpjImport,
  partnersNeedDetails,
  readPartnerProgress,
  startPublicDatasetImport,
  truncateCnpjPartners,
  truncatePgfnDebts,
  upsertCepGeo,
  upsertCnpjLegalNatures,
  upsertCnpjNatureCodes,
  upsertCnpjPartnerQualifications,
  upsertSimplesAnnexPrefixes,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { CEP_GEO_PERIOD, importCepGeo } from "./cep-geo-import.js";
import { importCnpjCityGeo } from "./city-geo-import.js";
import { importCnpjExtras, PartnerFilesPendingError } from "./cnpj-extras-import.js";
import { CNPJ_IMPORT_RUNNING_WITHIN_MS, isInBrazilOvernightWindow } from "./cnpj-updater.js";
import { importPgfnDebts } from "./pgfn-import.js";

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
 * Empresas files are not read again. When a newer Receita month finishes in `cnpj_base_imports`
 * than the last completed `cnpj-extras` period, schedules a monthly reload of natures + sócios
 * during the Brazil overnight window.
 */
export function nextPublicDatasetAction(state: {
  natures: number;
  partners: number;
  debts: number;
  geos: number;
  ceps: number;
  lastMonth: string | null;
  lastExtrasMonth?: string | null;
  inFlight: PublicDatasetInFlight[];
  /** Sócios failed recently: let PGFN go first instead of blocking on the same file. */
  skipExtras?: boolean;
  /** Sócios were read before their CPF and age band were kept: reload them once PGFN is in. */
  partnersStale?: boolean;
  /** True during the Brazil overnight window (01:00–05:00 America/Sao_Paulo). */
  inOvernightWindow?: boolean;
}): PublicDatasetAction {
  const extrasOpen = state.inFlight.find((row) => row.dataset === "cnpj-extras");
  const monthOf = (row: PublicDatasetInFlight | undefined, fallback: string) =>
    row?.period && row.period !== "pending" ? row.period : fallback;
  const overnight = state.inOvernightWindow ?? true;

  if (
    !state.skipExtras &&
    state.lastMonth &&
    state.natures > 0 &&
    (state.partners === 0 || extrasOpen)
  ) {
    return {
      type: "cnpj-extras",
      stage: "partners",
      month: monthOf(extrasOpen, state.lastMonth),
      importId: extrasOpen?.id,
    };
  }
  if (!state.skipExtras && state.lastMonth && state.natures === 0) {
    return {
      type: "cnpj-extras",
      stage: "all",
      month: monthOf(extrasOpen, state.lastMonth),
      importId: extrasOpen?.id,
    };
  }
  // An unfinished PGFN import left only part of the debts: load it again.
  const pgfnOpen = state.inFlight.find((row) => row.dataset === "pgfn");
  if (state.debts === 0 || pgfnOpen) {
    return { type: "pgfn", importId: pgfnOpen?.id };
  }
  if (
    !state.skipExtras &&
    overnight &&
    state.lastMonth &&
    state.lastExtrasMonth &&
    state.lastMonth > state.lastExtrasMonth
  ) {
    return {
      type: "cnpj-extras",
      stage: "all",
      month: state.lastMonth,
    };
  }
  if (
    !state.skipExtras &&
    overnight &&
    state.partnersStale &&
    state.lastMonth &&
    state.natures > 0
  ) {
    return { type: "cnpj-extras", stage: "partners", month: state.lastMonth };
  }
  return { type: "idle" };
}

/**
 * The coordinates step, picked on its own: municipality centroids, then CEP centroids. They are
 * small, and what the map and radar need, so they run beside sócios and PGFN instead of after them.
 */
export function nextGeoAction(state: {
  geos: number;
  ceps: number;
  inFlight: PublicDatasetInFlight[];
}): PublicDatasetAction {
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

/** After sócios fail, PGFN gets this long before sócios are tried again. */
const EXTRAS_COOLDOWN_MS = 30 * 60_000;

/**
 * Loads the public datasets the monthly establishment import skips in the background:
 * municipality coordinates and CEP centroids (first, beside everything else, since the map needs them),
 * natureza jurídica, sócios, PGFN debts and Simples annex prefixes.
 * Monthly reloads of natureza jurídica + sócios follow `cnpj_base_imports` automatically during
 * the Brazil overnight window (01:00–05:00 America/Sao_Paulo) once the base import finishes.
 */
export function createPublicDatasetLoader(deps: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
  now?: () => number;
  overnightWindow?: { startHour: number; endHour: number };
}): () => Promise<void> {
  const now = deps.now ?? Date.now;
  const overnightWindow = deps.overnightWindow ?? { startHour: 1, endHour: 5 };
  const log = (message: string) => getLogger().info(`company base: ${message}`);
  let running = false;
  let extrasCooldownUntil = 0;
  const started = new Set<string>();

  function startAction(action: Exclude<PublicDatasetAction, { type: "idle" }>): Promise<void> {
    if (action.type === "cnpj-extras") return startExtras(action);
    if (action.type === "pgfn") return startPgfn(action);
    if (action.type === "city-geo") {
      started.add("city-geo");
      log("importing municipality coordinates");
      void importCnpjCityGeo({ prisma: deps.prisma, fetcher: deps.fetcher, log })
        .catch((error: unknown) => getLogger().error("city geo import failed", error))
        .finally(() => started.delete("city-geo"));
      return Promise.resolve();
    }
    return startCepGeo(action);
  }

  async function startExtras(action: Extract<PublicDatasetAction, { type: "cnpj-extras" }>) {
    const importId =
      action.importId ?? (await startPublicDatasetImport(deps.prisma, "cnpj-extras", action.month));
    started.add("cnpj-extras");
    log(
      action.stage === "partners"
        ? `resuming sócios of ${action.month} (natureza jurídica already loaded)`
        : `importing natureza jurídica and sócios of ${action.month}`,
    );
    void importCnpjExtras({
      month: action.month,
      stage: action.stage,
      fetcher: deps.fetcher,
      log,
      writes: {
        truncatePartners: () => truncateCnpjPartners(deps.prisma),
        partnerProgress: {
          read: () => readPartnerProgress(deps.prisma, importId),
          insert: (rows, progress) =>
            insertCnpjPartnersWithProgress(deps.prisma, importId, rows, progress),
        },
        natures: (rows) => upsertCnpjNatureCodes(deps.prisma, rows),
        qualifications: (rows) => upsertCnpjPartnerQualifications(deps.prisma, rows),
        legalNatures: (rows) => upsertCnpjLegalNatures(deps.prisma, rows),
        partners: (rows) => insertCnpjPartners(deps.prisma, rows),
      },
    })
      .then((result) =>
        finishPublicDatasetImport(
          deps.prisma,
          importId,
          result.legalNatures + result.partners,
          `${result.legalNatures} natures, ${result.partners} partners`,
        ),
      )
      .then(() => log(`cnpj extras of ${action.month} imported`))
      .catch((error: unknown) => {
        // The import row stays open with its per-file progress; PGFN goes first for a while.
        extrasCooldownUntil = Date.now() + EXTRAS_COOLDOWN_MS;
        if (error instanceof PartnerFilesPendingError) {
          log(`sócios paused, ${error.files.join(", ")} left for later; trying again in 30 min`);
        } else {
          getLogger().error("cnpj extras import failed", error);
        }
      })
      .finally(() => started.delete("cnpj-extras"));
  }

  async function startPgfn(action: Extract<PublicDatasetAction, { type: "pgfn" }>) {
    const importId =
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
        finishPublicDatasetImport(deps.prisma, importId, result.rows, result.period).then(
          () => result,
        ),
      )
      .then((result) => log(`PGFN ${result.period}: ${result.rows} inscriptions`))
      .catch((error: unknown) => getLogger().error("PGFN import failed", error))
      .finally(() => started.delete("pgfn"));
  }

  async function startCepGeo(action: Extract<PublicDatasetAction, { type: "cep-geo" }>) {
    const importId =
      action.importId ?? (await startPublicDatasetImport(deps.prisma, "cep-geo", CEP_GEO_PERIOD));
    started.add("cep-geo");
    log("importing CEP centroids");
    void importCepGeo({
      fetcher: deps.fetcher,
      log,
      writes: { upsert: (rows) => upsertCepGeo(deps.prisma, rows) },
    })
      .then((result) =>
        finishPublicDatasetImport(deps.prisma, importId, result.rows, result.period),
      )
      .then(() => log("CEP centroids imported"))
      .catch((error: unknown) => getLogger().error("CEP geo import failed", error))
      .finally(() => started.delete("cep-geo"));
  }

  return async () => {
    if (running) return;
    running = true;
    try {
      await upsertSimplesAnnexPrefixes(deps.prisma, [...SIMPLES_ANNEX_PREFIXES]);
      const [
        { natures },
        { partners },
        { debts },
        { geos },
        { ceps },
        last,
        inFlight,
        lastExtras,
        baseRunning,
      ] = await Promise.all([
        // Existence, not a count: these tables hold tens of millions of rows.
        deps.prisma.cnpjLegalNature
          .findFirst({ select: { root: true } })
          .then((row) => ({ natures: row ? 1 : 0 })),
        deps.prisma.cnpjPartner
          .findFirst({ select: { id: true } })
          .then((row) => ({ partners: row ? 1 : 0 })),
        deps.prisma.pgfnDebt.findFirst({ select: { cnpj: true } }).then((row) => ({
          debts: row ? 1 : 0,
        })),
        deps.prisma.cnpjCityGeo.count().then((geos) => ({ geos })),
        deps.prisma.cepGeo.findFirst({ select: { cep: true } }).then((row) => ({
          ceps: row ? 1 : 0,
        })),
        latestFinishedCnpjImport(deps.prisma),
        deps.prisma.publicDatasetImport.findMany({
          where: { finishedAt: null },
          select: { id: true, dataset: true, period: true },
        }),
        deps.prisma.publicDatasetImport.findFirst({
          where: { dataset: "cnpj-extras", finishedAt: { not: null } },
          orderBy: { finishedAt: "desc" },
          select: { period: true },
        }),
        cnpjImportRunning(deps.prisma, CNPJ_IMPORT_RUNNING_WITHIN_MS),
      ]);
      const geoAction = nextGeoAction({ geos, ceps, inFlight });
      if (geoAction.type !== "idle" && !started.has(geoAction.type)) {
        await startAction(geoAction);
      }
      // One heavy load at a time: never overlap sócios/PGFN with an active monthly CNPJ base import.
      if (baseRunning || started.has("cnpj-extras") || started.has("pgfn")) return;
      const partnersStale =
        partners > 0 && debts > 0 && !inFlight.some((row) => row.dataset === "cnpj-extras")
          ? await partnersNeedDetails(deps.prisma)
          : false;
      const currentMs = now();
      const action = nextPublicDatasetAction({
        natures,
        partners,
        debts,
        geos,
        ceps,
        lastMonth: last?.month ?? null,
        lastExtrasMonth: lastExtras?.period ?? null,
        inFlight,
        skipExtras: currentMs < extrasCooldownUntil,
        partnersStale,
        inOvernightWindow: isInBrazilOvernightWindow(currentMs, overnightWindow),
      });
      if (action.type === "idle" || started.has(action.type)) return;
      await startAction(action);
    } finally {
      running = false;
    }
  };
}
