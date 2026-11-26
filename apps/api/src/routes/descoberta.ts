import { companyBaseQueryOf } from "@althius/adapters";
import {
  descobertaCatalog,
  descobertaCnaeOptions,
  gridCellDegrees,
} from "@althius/contracts";
import {
  bestGeoPrecision,
  countDescoberta,
  decodeSearchCursor,
  descobertaGeoCoverage,
  listCitiesByState,
  listDescobertaDatasets,
  listNatureCodes,
  listPartnerQualifications,
  mapCountByGrid,
  mapCountByMunicipality,
  mapCountByState,
  mapPoints,
  radarCompanies,
  searchDescoberta,
  knownCnpjRoots,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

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
          return { field: "cnaes" as const, options: descobertaCnaeOptions(input.query, input.limit) };
        }
        if (input.field === "cities") {
          if (!input.state) {
            throw new ORPCError("BAD_REQUEST", { message: "Choose a state to list municipalities." });
          }
          const options = await listCitiesByState(deps.prisma, input.state, input.query, input.limit);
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
          searchDescoberta(deps.prisma, query, cursor ?? undefined),
          countDescoberta(deps.prisma, query),
        ]);
        return {
          items: page.items,
          nextCursor: page.nextCursor,
          ...(counted.exact ? { total: counted.total } : {}),
          totalIsExact: counted.exact,
        };
      }),

      mapAggregates: authed.descoberta.mapAggregates.handler(async ({ context, input }) => {
        const query = await queryOf(input.filters, 1, context.actor.spaceId);
        const geoPrecision = await bestGeoPrecision(deps.prisma);
        if (input.level === "uf") {
          const rows = await mapCountByState(deps.prisma, query);
          return {
            level: "uf" as const,
            geoPrecision,
            buckets: rows.map((row) => ({ state: row.state, count: Number(row.count) })),
          };
        }
        if (input.level === "municipality") {
          const rows = await mapCountByMunicipality(deps.prisma, query, input.bbox);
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
          throw new ORPCError("BAD_REQUEST", { message: "A bounding box is required for the grid." });
        }
        const cellDegrees = gridCellDegrees(input.zoom ?? 8);
        const rows = await mapCountByGrid(deps.prisma, query, input.bbox, cellDegrees);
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
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        const [result, geoPrecision] = await Promise.all([
          mapPoints(deps.prisma, query, input.bbox),
          bestGeoPrecision(deps.prisma),
        ]);
        return { ...result, geoPrecision };
      }),

      radar: authed.descoberta.radar.handler(async ({ context, input }) => {
        const query = await queryOf(input.filters, input.limit, context.actor.spaceId);
        const [result, geoPrecision] = await Promise.all([
          radarCompanies(deps.prisma, query, {
            latitude: input.latitude,
            longitude: input.longitude,
            radiusKm: input.radiusKm,
          }),
          bestGeoPrecision(deps.prisma),
        ]);
        return { ...result, geoPrecision };
      }),

      geoCoverage: authed.descoberta.geoCoverage.handler(async () => descobertaGeoCoverage(deps.prisma)),
    },
  };
}
