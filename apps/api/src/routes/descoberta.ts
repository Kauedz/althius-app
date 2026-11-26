import { companyBaseQueryOf } from "@althius/adapters";
import type { AddCandidateInput, DescobertaCompany } from "@althius/contracts";
import {
  DESCOBERTA_MONTHLY_LIST_QUOTA,
  descobertaCatalog,
  descobertaCnaeOptions,
  gridCellDegrees,
} from "@althius/contracts";
import {
  addCandidate,
  bestGeoPrecision,
  corridorCompanies,
  countDescoberta,
  countDescobertaListAdds,
  DescobertaTimeoutError,
  decodeSearchCursor,
  descobertaGeoCoverage,
  enqueueEnrichmentCnpjs,
  knownCnpjRoots,
  listCitiesByState,
  listDescobertaDatasets,
  listNatureCodes,
  listPartnerQualifications,
  mapCountByGrid,
  mapCountByMunicipality,
  mapCountByState,
  mapPoints,
  radarCompanies,
  saoPauloMonthWindow,
  searchDescoberta,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** What a company from the preloaded base becomes when it joins the Descoberta list. */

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
    const knownRoots =
      filters?.excludeKnown === true ? await knownCnpjRoots(deps.prisma, spaceId) : [];
    return companyBaseQueryOf(filters, { knownRoots, limit });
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
          items: page.items,
          nextCursor: page.nextCursor,
          ...(known ? { total: counted.total } : {}),
          totalIsExact: counted.exact,
          ...(counted.atLeast ? { totalIsLowerBound: true } : {}),
        };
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
          return { ...result, geoPrecision };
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
          return { ...result, geoPrecision };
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
          return { ...result, geoPrecision };
        } catch {
          // Too many companies along the way to rank in time: say so instead of failing the route.
          return { items: [], truncated: true, geoPrecision };
        }
      }),

      listQuota: authed.descoberta.listQuota.handler(async ({ context }) => {
        const { start, next } = saoPauloMonthWindow();
        const used = await countDescobertaListAdds(deps.prisma, context.actor.spaceId, start);
        return {
          monthlyQuota: DESCOBERTA_MONTHLY_LIST_QUOTA,
          used,
          remaining: Math.max(0, DESCOBERTA_MONTHLY_LIST_QUOTA - used),
          resetsAt: next.toISOString(),
        };
      }),

      enqueueEnrichment: authed.descoberta.enqueueEnrichment.handler(async ({ input }) => {
        const cnpjs = [...new Set(input.cnpjs)];
        const queued = await enqueueEnrichmentCnpjs(deps.prisma, cnpjs);
        return { queued, skipped: cnpjs.length - queued };
      }),

      addToList: authed.descoberta.addToList.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        return withListLock(spaceId, async () => {
          const { start, next } = saoPauloMonthWindow();
          const used = await countDescobertaListAdds(deps.prisma, spaceId, start);
          let remaining = Math.max(0, DESCOBERTA_MONTHLY_LIST_QUOTA - used);
          const source = input.source;
          let companies: DescobertaCompany[];
          if (source.kind === "radar") {
            if ((await bestGeoPrecision(deps.prisma)) === "none") {
              throw new ORPCError("PRECONDITION_FAILED", {
                message:
                  "Company locations are not loaded yet, so the radar cannot pick companies.",
              });
            }
            const query = await queryOf(source.filters, input.max, spaceId);
            const result = await radarCompanies(deps.prisma, query, {
              latitude: source.latitude,
              longitude: source.longitude,
              radiusKm: source.radiusKm,
            });
            companies = result.nearest;
          } else {
            const cnpjs = [...new Set(source.cnpjs)].slice(0, input.max);
            const query = await queryOf({ cnpjs }, cnpjs.length, spaceId);
            const page = await searchDescoberta(deps.prisma, query);
            const byCnpj = new Map(page.items.map((item) => [item.cnpj, item]));
            companies = cnpjs.flatMap((cnpj) => {
              const found = byCnpj.get(cnpj);
              return found ? [found] : [];
            });
          }
          const offered = companies.slice(0, input.max);
          let added = 0;
          let skipped = 0;
          let overQuota = 0;
          for (const company of offered) {
            if (remaining <= 0) {
              overQuota += 1;
              continue;
            }
            try {
              const result = await addCandidate(
                deps.prisma,
                spaceId,
                candidateOfBaseCompany(company),
                {
                  source: "descoberta",
                  createdByUserId: userId,
                },
              );
              if (!("error" in result) && result.result === "added") {
                added += 1;
                remaining -= 1;
              } else {
                skipped += 1;
              }
            } catch {
              skipped += 1;
            }
          }
          if (source.kind === "cnpjs")
            skipped += Math.min(input.max, source.cnpjs.length) - offered.length;
          return {
            requested: Math.max(
              offered.length,
              source.kind === "cnpjs" ? Math.min(input.max, new Set(source.cnpjs).size) : 0,
            ),
            added,
            skipped: Math.max(0, skipped),
            overQuota,
            remainingQuota: remaining,
            monthlyQuota: DESCOBERTA_MONTHLY_LIST_QUOTA,
            resetsAt: next.toISOString(),
          };
        });
      }),
    },
  };
}
