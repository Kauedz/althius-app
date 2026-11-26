import {
  cnpjImportRunning,
  finishCnpjImport,
  latestFinishedCnpjImport,
  type PrismaClient,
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
const RUNNING_WITHIN_MS = 12 * 60 * 60 * 1000;

/**
 * Keeps the CNPJ base up to date by itself: when the Federal Revenue has published a month newer than the last import
 * that finished, it imports that month for the same states and removes what the month no longer lists. A base never
 * imported is left alone, since the first import is a choice (a month, the states) made by hand with `cnpj:import`.
 * Called often (it is a reconciler), it asks the listing only every few hours, and a pass answers as soon as the
 * import has started, since reading the month takes hours: the import goes on in the background, once at a time.
 */
export function createCnpjBaseUpdater(deps: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
  now?: () => number;
}): (options?: { force?: boolean }) => Promise<void> {
  const now = deps.now ?? Date.now;
  const log = (message: string) => getLogger().info(`cnpj base: ${message}`);
  let running = false;
  let checkedAt = Number.NEGATIVE_INFINITY;

  return async (options) => {
    if (running) return;
    if (!options?.force && now() - checkedAt < CHECK_EVERY_MS) return;
    checkedAt = now();
    const { prisma } = deps;
    const last = await latestFinishedCnpjImport(prisma);
    if (!last || (await cnpjImportRunning(prisma, RUNNING_WITHIN_MS))) return;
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
      .then((result) => log(`${result.month} imported: ${result.establishments} establishments`))
      .catch((error: unknown) => getLogger().error("cnpj base import failed", error))
      .finally(() => {
        running = false;
        checkedAt = now();
        started();
      });
    // A pass does not wait for the hours of reading: only for the import to be on record, so no other one starts.
    await Promise.race([hasStarted, finished]);
  };
}
