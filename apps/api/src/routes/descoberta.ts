import { companyBaseQueryOf } from "@althius/adapters";
import type { AddCandidateInput, DescobertaCompany } from "@althius/contracts";
import {
  DESCOBERTA_ADD_ACTION,
  DISCOVERY_CREDITS_PER_COMPANY,
  descobertaCatalog,
  descobertaCnaeOptions,
  gridCellDegrees,
  LGPD_TERM_VERSION,
  withReceitaContactMask,
} from "@althius/contracts";
import {
  accountCnpjRoots,
  addCandidate,
  addDescobertaTag,
  addReceitaDetailsToAccount,
  bestGeoPrecision,
  corridorCompanies,
  countDescoberta,
  DescobertaTimeoutError,
  decodeSearchCursor,
  descobertaGeoCoverage,
  descobertaPeople,
  ENRICHMENT_ON_DEMAND_BACKLOG_MAX,
  enqueueEnrichmentCnpjs,
  onDemandEnrichmentBacklog,
  getPlatformCredits,
  isLgpdCovered,
  knownCnpjRoots,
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
  searchDescoberta,
  sendCandidateToAccounts,
  spendPlatformCredits,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { ORPCError } from "@orpc/server";
import { cachedMapQuery } from "../map-cache.js";
import type { RouterContext } from "./context.js";
import type { RouterDeps } from "../router.js";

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

/**
 * One addition at a time per company and workspace, across every API instance: the lock lives in Postgres and is held
 * while the credit is taken and the account made, so two tabs on two instances cannot both add (or refund) the same
 * company. Different companies never wait for each other; the credit balance has its own row lock.
 */
function withCompanyLock<T>(
  prisma: RouterDeps["prisma"],
  spaceId: string,
  root: string,
  run: () => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${`descoberta-add:${spaceId}:${root}`}, 0))::text AS "lock"
      `;
      return run();
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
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
    // The site audience and technology filters travel with the query as they come; the database reads them.
    return {
      ...companyBaseQueryOf(filters, { knownRoots, limit }),
      ...(filters?.trafficBand ? { trafficBand: filters.trafficBand } : {}),
      ...(filters?.techs ? { techs: filters.techs } : {}),
      ...(filters?.hasWebsiteSignals === true ? { hasWebsiteSignals: true } : {}),
    };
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
          const rows = await cachedMapQuery(["uf", query], () =>
            mapCountByState(deps.prisma, query),
          ).catch(aggregateTimeout);
          return {
            level: "uf" as const,
            geoPrecision,
            buckets: rows.map((row) => ({ state: row.state, count: Number(row.count) })),
          };
        }
        if (input.level === "municipality") {
          const rows = await cachedMapQuery(["municipality", query, input.bbox], () =>
            mapCountByMunicipality(deps.prisma, query, input.bbox),
          ).catch(aggregateTimeout);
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
        const bbox = input.bbox;
        const rows = await cachedMapQuery(["grid", query, bbox, cellDegrees], () =>
          mapCountByGrid(deps.prisma, query, bbox, cellDegrees),
        ).catch(aggregateTimeout);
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
          const result = await cachedMapQuery(["points", query, input.bbox], () =>
            mapPoints(deps.prisma, query, input.bbox),
          );
          const items = await markAccounts(context.actor.spaceId, result.items);
          return { ...result, items, geoPrecision };
        } catch (error) {
          if (!(error instanceof DescobertaTimeoutError)) throw error;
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
        } catch (error) {
          if (!(error instanceof DescobertaTimeoutError)) throw error;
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
        } catch (error) {
          if (!(error instanceof DescobertaTimeoutError)) throw error;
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
        // The queue is shared by every workspace: when on-demand requests already fill it, new ones wait.
        if (
          (await onDemandEnrichmentBacklog(deps.prisma)) + cnpjs.length >
          ENRICHMENT_ON_DEMAND_BACKLOG_MAX
        ) {
          throw new ORPCError("TOO_MANY_REQUESTS", {
            message: "Company lookups are busy. Try again in a few minutes.",
          });
        }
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
        const result = await (async () => {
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
            await withCompanyLock(deps.prisma, spaceId, company.root, async () => {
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
                return;
              }
              const giveBack = async () => {
                if (spent.entryId && !spent.reused)
                  await refundPlatformCredits(deps.prisma, spent.entryId);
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
                  return;
                }
                if (proposed.result === "in_accounts") {
                  await giveBack();
                  alreadyInAccounts += 1;
                  return;
                }
                const candidateId =
                  proposed.result === "added" || proposed.result === "exists"
                    ? proposed.candidate?.id
                    : undefined;
                if (!candidateId) {
                  await giveBack();
                  skipped += 1;
                  return;
                }
                const sent = await sendCandidateToAccounts(
                  deps.prisma,
                  spaceId,
                  candidateId,
                  userId,
                );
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
            });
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
        })();
        if (result.added > 0) await deps.accountEvents.notify(spaceId);
        return result;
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
