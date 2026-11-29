import type { PrismaClient } from "@althius/db";
import {
  cnpjImportRunning,
  finishCnpjImport,
  latestFinishedCnpjImport,
  pruneStaleCnpjGeocodes,
  refreshCnpjMapCnaeCounts,
  refreshCnpjMapCounts,
  startCnpjImport,
  sweepCnpjBase,
  updateCnpjSimples,
  upsertCnpjCities,
  upsertCnpjCompanies,
  upsertCnpjEstablishments,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { monthNeedsRefresh } from "./cnpj-daily.js";
import { importCnpjBase, latestMonth, monthLastModified } from "./cnpj-import.js";

/** How often the Federal Revenue's listing is asked for a newer month: it publishes one a month. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** An import started this recently and not finished is taken to be still reading, in this or another process. */
export const CNPJ_IMPORT_RUNNING_WITHIN_MS = 12 * 60 * 60 * 1000;

const BRAZIL_HOUR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  hourCycle: "h23",
});

/**
 * True during the quiet overnight window in Brazil (default 01:00–05:00 America/Sao_Paulo),
 * when multi-hour Receita imports will not contend with daytime users.
 */
export function isInBrazilOvernightWindow(
  timestampMs: number,
  window: { startHour: number; endHour: number } = { startHour: 1, endHour: 5 },
): boolean {
  const hour = Number(BRAZIL_HOUR_FORMATTER.format(new Date(timestampMs)));
  if (!Number.isInteger(hour)) return false;
  if (window.startHour < window.endHour) {
    return hour >= window.startHour && hour < window.endHour;
  }
  return hour >= window.startHour || hour < window.endHour;
}

/**
 * Keeps the CNPJ base up to date by itself: when the Federal Revenue has published a month newer than the last import
 * that finished, it imports that month for the same states and removes what the month no longer lists. A base never
 * imported is left alone, since the first import is a choice (a month, the states) made by hand with `cnpj:import`.
 * Automatic worker checks only start a new import during the overnight window in Brazil (01:00–05:00 America/Sao_Paulo)
 * so heavy monthly writes do not disturb daytime users.
 */
export function createCnpjBaseUpdater(deps: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
  now?: () => number;
  overnightWindow?: { startHour: number; endHour: number };
}): (options?: { force?: boolean; wait?: boolean }) => Promise<void> {
  const now = deps.now ?? Date.now;
  const overnightWindow = deps.overnightWindow ?? { startHour: 1, endHour: 5 };
  const log = (message: string) => getLogger().info(`cnpj base: ${message}`);
  let running = false;
  let checkedAt = Number.NEGATIVE_INFINITY;

  return async (options) => {
    if (running) return;
    const currentMs = now();
    if (!options?.force) {
      if (!isInBrazilOvernightWindow(currentMs, overnightWindow)) return;
      if (currentMs - checkedAt < CHECK_EVERY_MS) return;
    }
    checkedAt = currentMs;
    const { prisma } = deps;
    const last = await latestFinishedCnpjImport(prisma);
    if (!last || (await cnpjImportRunning(prisma, CNPJ_IMPORT_RUNNING_WITHIN_MS))) return;
    const fetcher = deps.fetcher ?? fetch;
    const month = await latestMonth(fetcher);
    let listingModified: Date | undefined;
    try {
      listingModified = await monthLastModified(fetcher, month);
    } catch {
      listingModified = undefined;
    }
    if (
      !monthNeedsRefresh({
        latestMonth: month,
        importedMonth: last.month,
        listingModified,
        importedAt: last.finishedAt,
      })
    ) {
      return;
    }

    running = true;
    log(`importing ${month}, newer than ${last.month}`);
    let started!: () => void;
    const hasStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const scopedStates = last.states.filter((state) => state && state !== "*");
    const refreshStates = scopedStates.length > 0 ? scopedStates : undefined;
    const finished = importCnpjBase({
      month,
      states: last.states,
      fetcher: deps.fetcher,
      log,
      writes: {
        start: async (monthOf, states) => {
          const id = await startCnpjImport(prisma, monthOf, states);
          started();
          return id;
        },
        finish: (id, rows) => finishCnpjImport(prisma, id, rows),
        cities: (rows) => upsertCnpjCities(prisma, rows),
        establishments: (rows) => upsertCnpjEstablishments(prisma, rows),
        companies: (rows) => upsertCnpjCompanies(prisma, rows),
        simples: (rows) => updateCnpjSimples(prisma, rows),
        sweep: (id) => sweepCnpjBase(prisma, id),
      },
    })
      .then(async (result) => {
        log(`${result.month} imported: ${result.establishments} establishments`);
        try {
          const rows = await refreshCnpjMapCounts(prisma);
          log(`cnpj_map_counts refreshed: ${rows} rows`);
        } catch (error: unknown) {
          getLogger().error("cnpj_map_counts refresh failed", error);
        }
        try {
          const cnae = await refreshCnpjMapCnaeCounts(prisma, { states: refreshStates, log });
          log(`cnpj_map_cnae_counts refreshed: ${cnae.rows} rows across ${cnae.states} state(s)`);
        } catch (error: unknown) {
          getLogger().error("cnpj_map_cnae_counts refresh failed", error);
        }
        try {
          const pruned = await pruneStaleCnpjGeocodes(prisma);
          if (pruned > 0) log(`cnpj_geocodes pruned: ${pruned} closed establishment(s)`);
        } catch (error: unknown) {
          getLogger().error("cnpj_geocodes prune failed", error);
        }
        // New street-number coordinates (`cnpj_geocodes`) still come from the offline OSM pipeline outside the worker.
      })
      .catch((error: unknown) => getLogger().error("cnpj base import failed", error))
      .finally(() => {
        running = false;
        checkedAt = now();
        started();
      });
    // Worker reconciler passes only wait until the import is recorded; CLI callers pass wait: true.
    await (options?.wait ? finished : Promise.race([hasStarted, finished]));
  };
}
