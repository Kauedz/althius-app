import {
  buildDescobertaSignalCriteria,
  companyBaseQueryOf,
  matchDescobertaSignalsFromIndex,
} from "@althius/adapters";
import type { AddCandidateInput, DescobertaCompany } from "@althius/contracts";
import {
  DESCOBERTA_ADD_ACTION,
  DESCOBERTA_ADD_BATCH_MAX,
  DESCOBERTA_SIGNAL_SCAN_MAX,
  DISCOVERY_CREDITS_PER_COMPANY,
  descobertaCatalog,
  descobertaCnaeOptions,
  discoveryCredits,
  gridCellDegrees,
  LGPD_TERM_VERSION,
  withReceitaContactMask,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import {
  accountCnpjRoots,
  addCandidate,
  addDescobertaTag,
  addReceitaDetailsToAccount,
  bestGeoPrecision,
  corridorCompanies,
  countDescoberta,
  createRound,
  DescobertaTimeoutError,
  decodeSearchCursor,
  descobertaGeoCoverage,
  descobertaPeople,
  enqueueEnrichmentCnpjs,
  getPlatformCredits,
  isLgpdCovered,
  knownCnpjRoots,
  listAllMetaAdIndexAdvertisers,
  listCitiesByState,
  listDescobertaDatasets,
  listDescobertaTags,
  listNatureCodes,
  listPartnerQualifications,
  listTaggedDescobertaCompanies,
  mapCountByGrid,
  mapCountByMunicipality,
  mapCountByState,
  mapPoints,
  radarCompanies,
  refundPlatformCredits,
  removeDescobertaTag,
  requestRoundRun,
  searchDescoberta,
  sendCandidateToAccounts,
  spendPlatformCredits,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";
import { enforceMemberCreditAllowance, wakeDiscoveryWorker } from "./discovery.js";

/** What a company from the preloaded base becomes on its way to Minhas Contas. */

/** A map or dashboard count that took too long says so in words, instead of failing as a server error. */
function aggregateTimeout(error: unknown): never {
  if (error instanceof DescobertaTimeoutError) {
    throw new ORPCError("TIMEOUT", {
      message: "This map is taking too long. Add a state, city or activity (CNAE) to narrow it.",
    });
  }
  throw error;
}

export function candidateOfBaseCompany(company: DescobertaCompany): AddCandidateInput {
  const name = (company.tradeName?.trim() || company.legalName?.trim() || company.cnpj).slice(
    0,
    200,
  );
  const website = company.website?.trim();
  let domain: string | undefined;
  if (website) {
    try {
      domain = new URL(website.includes("://") ? website : `https://${website}`).hostname.replace(
        /^www\./,
        "",
      );
    } catch {
      domain = undefined;
    }
  }
  return {
    name,
    cnpj: company.cnpj,
    ...(domain ? { domain } : {}),
    ...(company.cnaeText ? { segment: company.cnaeText.slice(0, 120) } : {}),
    location: {
      ...(company.street ? { street: company.street } : {}),
      ...(company.number ? { number: company.number } : {}),
      ...(company.district ? { district: company.district } : {}),
      ...(company.postalCode ? { postalCode: company.postalCode } : {}),
      city: company.city,
      state: company.state,
      country: "BR",
      ...(company.latitude !== null && company.longitude !== null
        ? { latitude: company.latitude, longitude: company.longitude }
        : {}),
    },
  };
}

/** One list addition at a time per workspace, so two tabs cannot both spend the last of the quota. */
const listLocks = new Map<string, Promise<unknown>>();
function withListLock<T>(spaceId: string, run: () => Promise<T>): Promise<T> {
  const previous = listLocks.get(spaceId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(run);
  listLocks.set(spaceId, next);
  void next
    .finally(() => {
      if (listLocks.get(spaceId) === next) listLocks.delete(spaceId);
    })
    .catch(() => undefined);
  return next;
}

export function descobertaRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;

  const queryOf = async (
    filters: Parameters<typeof companyBaseQueryOf>[0],
    limit: number,
    spaceId: string,
  ) => {
    const [known, accounts] = await Promise.all([
      filters?.excludeKnown === true ? knownCnpjRoots(deps.prisma, spaceId) : [],
      filters?.hideAccounts === true ? accountCnpjRoots(deps.prisma, spaceId) : [],
    ]);
    const knownRoots = [...new Set([...known, ...accounts])];
    return companyBaseQueryOf(filters, { knownRoots, limit });
  };

  /** Marks the companies already in Minhas Contas, so the screen shows the badge and keeps them out of a selection. */
  const markAccounts = async <T extends DescobertaCompany>(
    spaceId: string,
    items: readonly T[],
  ): Promise<T[]> => {
    if (items.length === 0) return [...items];
    const inAccounts = new Set(await accountCnpjRoots(deps.prisma, spaceId));
    // Receita phone and e-mail stay masked until the company is in the space's accounts.
    return items.map((item) => withReceitaContactMask(item, inAccounts.has(item.root)));
  };

  return {
    descoberta: {
      catalog: authed.descoberta.catalog.handler(async () => {
        const datasets = await listDescobertaDatasets(deps.prisma);
        return descobertaCatalog(datasets);
      }),

      options: authed.descoberta.options.handler(async ({ input }) => {
        if (input.field === "cnaes") {
          return {
            field: "cnaes" as const,
            options: descobertaCnaeOptions(input.query, input.limit),
          };
        }
        if (input.field === "cities") {
          if (!input.state) {
            throw new ORPCError("BAD_REQUEST", {
              message: "Choose a state to list municipalities.",
            });
          }
          const options = await listCitiesByState(
            deps.prisma,
            input.state,
            input.query,
            input.limit,
          );
          return { field: "cities" as const, options };
        }
        if (input.field === "legalNatures") {
          const options = await listNatureCodes(deps.prisma, input.query, input.limit);
          return { field: "legalNatures" as const, options };
        }
        const options = await listPartnerQualifications(deps.prisma, input.query, input.limit);
        return { field: "partnerQualifications" as const, options };
      }),

      search: authed.descoberta.search.handler(async ({ context, input }) => {
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        const cursor = input.cursor ? decodeSearchCursor(input.cursor) : undefined;
        if (input.cursor && !cursor) {
          throw new ORPCError("BAD_REQUEST", { message: "The search cursor is not valid." });
        }
        const [page, counted] = await Promise.all([
          searchDescoberta(deps.prisma, query, cursor ?? undefined).catch((error: unknown) => {
            if (error instanceof DescobertaTimeoutError) {
              throw new ORPCError("TIMEOUT", {
                message:
                  "This search is taking too long. Add a state, city or activity (CNAE) to narrow it.",
              });
            }
            throw error;
          }),
          countDescoberta(deps.prisma, query),
        ]);
        const known = counted.exact || counted.atLeast === true || counted.total > 0;
        return {
          items: await markAccounts(context.actor.spaceId, page.items),
          nextCursor: page.nextCursor,
          ...(known ? { total: counted.total } : {}),
          totalIsExact: counted.exact,
          ...(counted.atLeast ? { totalIsLowerBound: true } : {}),
        };
      }),

      people: authed.descoberta.people.handler(async ({ context, input }) => {
        const spaceId = context.actor.spaceId;
        const query = await queryOf(input.filters, input.limit, spaceId);
        const cursor = input.cursor ? decodeSearchCursor(input.cursor) : undefined;
        if (input.cursor && !cursor) {
          throw new ORPCError("BAD_REQUEST", { message: "The search cursor is not valid." });
        }
        const page = await descobertaPeople(
          deps.prisma,
          query,
          { qualifications: input.qualifications, ageBands: input.ageBands, name: input.name },
          cursor ?? undefined,
        ).catch((error: unknown) => {
          if (error instanceof DescobertaTimeoutError) {
            throw new ORPCError("TIMEOUT", {
              message:
                "This search is taking too long. Add a state, city or activity (CNAE) to narrow it.",
            });
          }
          throw error;
        });
        const accounts = new Set(await accountCnpjRoots(deps.prisma, spaceId));
        const byRoot = new Map(page.companies.map((company) => [company.root, company]));
        const items = page.partners.flatMap((partner) => {
          const company = byRoot.get(partner.root);
          if (!company) return [];
          return [
            {
              id: String(partner.id),
              name: partner.name,
              kind: partner.kind,
              qualification: partner.qualification,
              qualificationText: partner.qualificationText,
              ageBand: partner.ageBand && partner.ageBand !== "0" ? partner.ageBand : null,
              enteredAt: partner.enteredAt,
              document: partner.document,
              company: {
                cnpj: company.cnpj,
                root: company.root,
                name: company.tradeName?.trim() || company.legalName?.trim() || company.cnpj,
                city: company.city,
                state: company.state,
                inAccounts: accounts.has(company.root),
              },
            },
          ];
        });
        return { items, companies: page.companies.length, nextCursor: page.nextCursor };
      }),

      mapAggregates: authed.descoberta.mapAggregates.handler(async ({ context, input }) => {
        const query = await queryOf(input.filters, 1, context.actor.spaceId);
        const geoPrecision = await bestGeoPrecision(deps.prisma);
        if (input.level !== "uf" && geoPrecision === "none") {
          return input.level === "municipality"
            ? { level: "municipality" as const, geoPrecision, buckets: [] }
            : {
                level: "grid" as const,
                cellDegrees: gridCellDegrees(input.zoom ?? 8),
                geoPrecision,
                buckets: [],
              };
        }
        if (input.level === "uf") {
          const rows = await mapCountByState(deps.prisma, query).catch(aggregateTimeout);
          return {
            level: "uf" as const,
            geoPrecision,
            buckets: rows.map((row) => ({ state: row.state, count: Number(row.count) })),
          };
        }
        if (input.level === "municipality") {
          const rows = await mapCountByMunicipality(deps.prisma, query, input.bbox).catch(
            aggregateTimeout,
          );
          return {
            level: "municipality" as const,
            geoPrecision,
            buckets: rows.map((row) => ({
              state: row.state,
              cityCode: row.cityCode,
              city: row.city,
              count: Number(row.count),
              ...(row.latitude !== null ? { latitude: row.latitude } : {}),
              ...(row.longitude !== null ? { longitude: row.longitude } : {}),
            })),
          };
        }
        if (!input.bbox) {
          throw new ORPCError("BAD_REQUEST", {
            message: "A bounding box is required for the grid.",
          });
        }
        const cellDegrees = gridCellDegrees(input.zoom ?? 8);
        const rows = await mapCountByGrid(deps.prisma, query, input.bbox, cellDegrees).catch(
          aggregateTimeout,
        );
        return {
          level: "grid" as const,
          cellDegrees,
          geoPrecision,
          buckets: rows.map((row) => ({
            latitude: row.latitude,
            longitude: row.longitude,
            count: Number(row.count),
          })),
        };
      }),

      mapPoints: authed.descoberta.mapPoints.handler(async ({ context, input }) => {
        const geoPrecision = await bestGeoPrecision(deps.prisma);
        // No coordinates loaded yet: nothing can be placed, and scanning the base would only time out.
        if (geoPrecision === "none") return { items: [], truncated: false, geoPrecision };
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        try {
          const result = await mapPoints(deps.prisma, query, input.bbox);
          const items = await markAccounts(context.actor.spaceId, result.items);
          return { ...result, items, geoPrecision };
        } catch {
          return { items: [], truncated: true, geoPrecision };
        }
      }),

      radar: authed.descoberta.radar.handler(async ({ context, input }) => {
        const geoPrecision = await bestGeoPrecision(deps.prisma);
        if (geoPrecision === "none") {
          return { count: 0, countIsExact: true, nearest: [], geoPrecision };
        }
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        try {
          const result = await radarCompanies(deps.prisma, query, {
            latitude: input.latitude,
            longitude: input.longitude,
            radiusKm: input.radiusKm,
          });
          const nearest = await markAccounts(context.actor.spaceId, result.nearest);
          return { ...result, nearest, geoPrecision };
        } catch {
          throw new ORPCError("SERVICE_UNAVAILABLE", {
            message:
              "Too many companies in this radius to rank in time. Narrow the filters or the radius.",
          });
        }
      }),

      geoCoverage: authed.descoberta.geoCoverage.handler(async () =>
        descobertaGeoCoverage(deps.prisma),
      ),

      corridor: authed.descoberta.corridor.handler(async ({ context, input }) => {
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        const geoPrecision = await bestGeoPrecision(deps.prisma);
        if (geoPrecision === "none") return { items: [], truncated: false, geoPrecision };
        try {
          const result = await corridorCompanies(deps.prisma, query, input.path, input.corridorKm);
          const items = await markAccounts(context.actor.spaceId, result.items);
          return { ...result, items, geoPrecision };
        } catch {
          // Too many companies along the way to rank in time: say so instead of failing the route.
          return { items: [], truncated: true, geoPrecision };
        }
      }),

      listQuota: authed.descoberta.listQuota.handler(async ({ context }) => {
        const { organizationId } = await deps.prisma.space.findUniqueOrThrow({
          where: { id: context.actor.spaceId },
          select: { organizationId: true },
        });
        const credits = await getPlatformCredits(deps.prisma, organizationId, new Date());
        return {
          monthlyQuota: credits.monthlyAllowance,
          used: Math.max(0, credits.monthlyAllowance - credits.balance.monthlyRemaining),
          remaining: credits.balance.total,
          resetsAt: credits.resetsAt.toISOString(),
        };
      }),

      enqueueEnrichment: authed.descoberta.enqueueEnrichment.handler(async ({ input }) => {
        const cnpjs = [...new Set(input.cnpjs)];
        const queued = await enqueueEnrichmentCnpjs(deps.prisma, cnpjs);
        return { queued, skipped: cnpjs.length - queued };
      }),

      /**
       * The one Descoberta action: the companies become accounts (Minhas Contas). Each new account costs a credit, taken
       * before it is made and given back if it is not; companies already in Minhas Contas are skipped and never charged.
       */
      addToList: authed.descoberta.addToList.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        // Same term as sending a candidate to Accounts: without it nothing becomes an account.
        const accepted = await isLgpdCovered(deps.prisma, {
          spaceId,
          userId,
          kind: "discovery_send",
          version: LGPD_TERM_VERSION,
        });
        if (!accepted) {
          throw new ORPCError("FORBIDDEN", { message: "LGPD_ACCEPTANCE_REQUIRED" });
        }
        const result = await withListLock(spaceId, async () => {
          const { organizationId } = await deps.prisma.space.findUniqueOrThrow({
            where: { id: spaceId },
            select: { organizationId: true },
          });
          const source = input.source;
          let companies: DescobertaCompany[];
          let missing = 0;
          if (source.kind === "radar") {
            if ((await bestGeoPrecision(deps.prisma)) === "none") {
              throw new ORPCError("PRECONDITION_FAILED", {
                message:
                  "Company locations are not loaded yet, so the radar cannot pick companies.",
              });
            }
            // The nearest companies not yet in Minhas Contas, so the quota goes to new ones.
            const query = await queryOf(
              { ...(source.filters ?? {}), hideAccounts: true },
              input.max,
              spaceId,
            );
            const found = await radarCompanies(deps.prisma, query, {
              latitude: source.latitude,
              longitude: source.longitude,
              radiusKm: source.radiusKm,
            });
            companies = found.nearest.slice(0, input.max);
          } else {
            const cnpjs = [...new Set(source.cnpjs)].slice(0, input.max);
            const query = await queryOf({ cnpjs }, cnpjs.length, spaceId);
            const page = await searchDescoberta(deps.prisma, query);
            const byCnpj = new Map(page.items.map((item) => [item.cnpj, item]));
            companies = cnpjs.flatMap((cnpj) => {
              const item = byCnpj.get(cnpj);
              return item ? [item] : [];
            });
            missing = cnpjs.length - companies.length;
          }
          const accountRoots = new Set(await accountCnpjRoots(deps.prisma, spaceId));
          let added = 0;
          let alreadyInAccounts = 0;
          let skipped = missing;
          let overQuota = 0;
          let outOfCredits = false;
          for (const company of companies) {
            if (accountRoots.has(company.root)) {
              alreadyInAccounts += 1;
              continue;
            }
            if (outOfCredits) {
              overQuota += 1;
              continue;
            }
            // The credit is taken first, named by the company so asking again is not a second charge.
            const spent = await spendPlatformCredits(
              deps.prisma,
              {
                organizationId,
                credits: DISCOVERY_CREDITS_PER_COMPANY,
                action: DESCOBERTA_ADD_ACTION,
                spaceId,
                userId,
                source: `descoberta-add:${spaceId}:${company.root}`,
              },
              new Date(),
            );
            if (!spent.ok) {
              outOfCredits = true;
              overQuota += 1;
              continue;
            }
            const giveBack = async () => {
              if (spent.entryId) await refundPlatformCredits(deps.prisma, spent.entryId);
            };
            try {
              const proposed = await addCandidate(
                deps.prisma,
                spaceId,
                candidateOfBaseCompany(company),
                { source: "descoberta", createdByUserId: userId },
              );
              if ("error" in proposed) {
                await giveBack();
                skipped += 1;
                continue;
              }
              if (proposed.result === "in_accounts") {
                await giveBack();
                alreadyInAccounts += 1;
                continue;
              }
              const candidateId =
                proposed.result === "added" || proposed.result === "exists"
                  ? proposed.candidate?.id
                  : undefined;
              if (!candidateId) {
                await giveBack();
                skipped += 1;
                continue;
              }
              const sent = await sendCandidateToAccounts(deps.prisma, spaceId, candidateId, userId);
              if (sent.ok) {
                added += 1;
                accountRoots.add(company.root);
                // The full Receita phone and every partner go onto the account now that it is theirs.
                await addReceitaDetailsToAccount(deps.prisma, {
                  spaceId,
                  accountId: sent.value.accountId,
                  cnpj: company.cnpj,
                  userId,
                }).catch((error: unknown) => {
                  getLogger().error("descoberta: Receita details not copied", error);
                });
              } else {
                await giveBack();
                skipped += 1;
              }
            } catch {
              await giveBack().catch(() => undefined);
              skipped += 1;
            }
          }
          const after = await getPlatformCredits(deps.prisma, organizationId, new Date());
          return {
            requested: companies.length + missing,
            added,
            alreadyInAccounts,
            skipped,
            overQuota,
            remainingQuota: after.balance.total,
            monthlyQuota: after.monthlyAllowance,
            resetsAt: after.resetsAt.toISOString(),
          };
        });
        if (result.added > 0) await deps.accountEvents.notify(spaceId);
        return result;
      }),

      /**
       * Dedicated signal scan over up to 200 filtered companies:
       * checks the nightly 04:00 index and local Receita registry first, then queues live verification
       * only for the companies that still need it — without the generic 25-company round cap.
       */
      scanSignals: authed.descoberta.scanSignals.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const unknown = input.signals.find((signal) => !SIGNAL_DISCOVERY_RECIPES[signal]);
        if (unknown) {
          throw new ORPCError("BAD_REQUEST", { message: `Unknown signal: ${unknown}` });
        }

        const limit = Math.min(
          input.limit ?? DESCOBERTA_SIGNAL_SCAN_MAX,
          DESCOBERTA_SIGNAL_SCAN_MAX,
        );
        const query = await queryOf(input.filters, limit, spaceId);
        const page = await searchDescoberta(deps.prisma, query).catch((error: unknown) => {
          if (error instanceof DescobertaTimeoutError) {
            throw new ORPCError("TIMEOUT", {
              message:
                "This search is taking too long. Add a state, city or activity (CNAE) to narrow it.",
            });
          }
          throw error;
        });

        const companies = page.items.slice(0, limit);
        const cnpjs = companies.map((company) => company.cnpj);
        if (companies.length === 0) {
          return {
            roundId: null,
            cnpjs: [],
            indexHits: [],
            pendingLiveCount: 0,
            estimatedCredits: 0,
          };
        }

        const metaAdvertisers =
          input.signals.includes("anuncios-meta") && deps.prisma.metaAdLibraryAdvertiser
            ? await listAllMetaAdIndexAdvertisers(deps.prisma, "BR", 5_000).catch(() => [])
            : [];

        const matched = matchDescobertaSignalsFromIndex({
          companies,
          signals: input.signals,
          allSignalsRequired: input.allSignalsRequired,
          signalWindowDays: input.signalWindowDays,
          metaAdvertisers,
        });

        if (matched.pendingLiveCnpjs.length === 0 || matched.liveSignals.length === 0) {
          return {
            roundId: null,
            cnpjs,
            indexHits: matched.indexHits,
            pendingLiveCount: 0,
            estimatedCredits: 0,
          };
        }

        const criteria = buildDescobertaSignalCriteria({
          filters: input.filters,
          signals: matched.liveSignals,
          allSignalsRequired: input.allSignalsRequired,
          jobRoles: input.jobRoles,
          postedWithin: input.postedWithin,
          cnpjs: matched.pendingLiveCnpjs,
        });
        const estimatedCredits = discoveryCredits({
          requested: matched.pendingLiveCnpjs.length,
          criteria,
        }).estimate;

        await enforceMemberCreditAllowance(deps.prisma, {
          spaceId,
          userId,
          cost: estimatedCredits,
          confirmOverLimit: input.confirmOverLimit,
        });

        const label = input.summary?.trim() || matched.liveSignals.join(", ");
        const created = await createRound(
          deps.prisma,
          spaceId,
          {
            name: `Signals in ${matched.pendingLiveCnpjs.length} companies · ${label}`.slice(0, 80),
            criteria,
            frequency: "manual",
            maxResults: matched.pendingLiveCnpjs.length,
            enabled: true,
          },
          { createdByUserId: userId },
        );
        await requestRoundRun(deps.prisma, spaceId, created.id);
        await wakeDiscoveryWorker(deps, spaceId);

        return {
          roundId: created.id,
          cnpjs,
          indexHits: matched.indexHits,
          pendingLiveCount: matched.pendingLiveCnpjs.length,
          estimatedCredits,
        };
      }),

      listTags: authed.descoberta.listTags.handler(async ({ context, input }) =>
        listDescobertaTags(deps.prisma, context.actor.spaceId, input?.cnpjs),
      ),

      addTag: authed.descoberta.addTag.handler(async ({ context, input }) =>
        addDescobertaTag(deps.prisma, context.actor.spaceId, {
          cnpjs: input.cnpjs,
          tag: input.tag,
          userId: context.actor.userId,
        }),
      ),

      removeTag: authed.descoberta.removeTag.handler(async ({ context, input }) =>
        removeDescobertaTag(deps.prisma, context.actor.spaceId, {
          cnpj: input.cnpj,
          tag: input.tag,
        }),
      ),

      listTagged: authed.descoberta.listTagged.handler(async ({ context, input }) =>
        listTaggedDescobertaCompanies(deps.prisma, context.actor.spaceId, input?.tag),
      ),
    },
  };
}
