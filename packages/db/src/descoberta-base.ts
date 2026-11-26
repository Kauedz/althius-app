import { employeeBandOf, simplesAnnexOf } from "@althius/contracts";
import { cnaeByCode } from "@althius/contracts/cnae-catalog";
import type {
  BBox,
  CompanyBaseFilter,
  DescobertaCompany,
  GeoPrecision,
} from "@althius/contracts";
import { Prisma, type PrismaClient } from "./generated/prisma/client.js";
import { buildCnpjBaseWhere, type CnpjBaseQuery, latestFinishedCnpjImport } from "./cnpj-base.js";

type Db = Pick<PrismaClient, "$executeRaw" | "$queryRaw">;
type ReadDb = Pick<PrismaClient, "$queryRaw">;

const POINT_LAT = Prisma.sql`COALESCE(cep."lat", geo."lat")`;
const POINT_LNG = Prisma.sql`COALESCE(cep."lng", geo."lng")`;
const POINT_PRECISION = Prisma.sql`CASE
  WHEN cep."lat" IS NOT NULL THEN 'cep'
  WHEN geo."lat" IS NOT NULL THEN 'municipality'
  ELSE 'none'
END`;

const GEO_JOINS = Prisma.sql`
  LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
  LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"`;

const RESULT_COLUMNS = Prisma.sql`
  e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae",
  e."state", e."cityCode", e."street", e."number", e."district",
  e."postalCode", e."phone", e."emailDomain",
  ci."name" AS "cityName",
  c."legalName", c."size", c."capital", c."simples", c."mei",
  ${POINT_LAT} AS "latitude",
  ${POINT_LNG} AS "longitude",
  ${POINT_PRECISION} AS "geoPrecision",
  en."website", en."instagram", en."linkedin", en."facebook",
  d."total" AS "debtTotal", d."fgts" AS "debtFgts",
  d."previdenciaria" AS "debtPrevidenciaria", d."naoPrevidenciaria" AS "debtNaoPrevidenciaria"`;

const RESULT_JOINS = (needsCompanyJoin: boolean) => Prisma.sql`
  FROM "cnpj_establishments" e
  JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
  ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.sql`LEFT JOIN "cnpj_companies" c ON c."root" = e."root"`}
  ${GEO_JOINS}
  LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
  LEFT JOIN "pgfn_debts" d ON d."cnpj" = e."cnpj"`;

export type DescobertaRow = {
  cnpj: string;
  root: string;
  headOffice: boolean;
  tradeName: string | null;
  openedAt: string | null;
  mainCnae: string;
  state: string;
  cityCode: string;
  street: string | null;
  number: string | null;
  district: string | null;
  postalCode: string | null;
  phone: string | null;
  emailDomain: string | null;
  cityName: string;
  legalName: string | null;
  size: string | null;
  capital: number | null;
  simples: boolean | null;
  mei: boolean | null;
  latitude: number | null;
  longitude: number | null;
  geoPrecision: GeoPrecision;
  website: string | null;
  instagram: string | null;
  linkedin: string | null;
  facebook: string | null;
  debtTotal: number | null;
  debtFgts: number | null;
  debtPrevidenciaria: number | null;
  debtNaoPrevidenciaria: number | null;
  distanceKm?: number | null;
};

export function encodeSearchCursor(openedAt: string | null, cnpj: string): string {
  return Buffer.from(JSON.stringify({ o: openedAt, c: cnpj }), "utf8").toString("base64url");
}

export function decodeSearchCursor(
  cursor: string,
): { openedAt: string | null; cnpj: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      o?: unknown;
      c?: unknown;
    };
    if (typeof parsed.c === "string" && (parsed.o === null || typeof parsed.o === "string")) {
      return { openedAt: parsed.o, cnpj: parsed.c };
    }
  } catch {
    /* invalid cursor */
  }
  return null;
}

function cursorWhere(cursor: { openedAt: string | null; cnpj: string }): Prisma.Sql {
  if (cursor.openedAt !== null) {
    return Prisma.sql`(
      e."openedAt" < ${cursor.openedAt}
      OR (e."openedAt" = ${cursor.openedAt} AND e."cnpj" > ${cursor.cnpj})
      OR e."openedAt" IS NULL
    )`;
  }
  return Prisma.sql`(e."openedAt" IS NULL AND e."cnpj" > ${cursor.cnpj})`;
}

function bboxWhere(bbox: BBox): Prisma.Sql {
  return Prisma.sql`${POINT_LAT} IS NOT NULL
    AND ${POINT_LAT} BETWEEN ${bbox.south} AND ${bbox.north}
    AND ${POINT_LNG} BETWEEN ${bbox.west} AND ${bbox.east}`;
}

export function companyToDto(row: DescobertaRow): DescobertaCompany {
  const band = employeeBandOf(row.size, row.mei, row.mainCnae);
  const annex = simplesAnnexOf(row.mainCnae);
  const listed = (value: string | null | undefined) => (value && value.length > 0 ? value : undefined);
  return {
    cnpj: row.cnpj,
    root: row.root,
    legalName: row.legalName,
    tradeName: row.tradeName,
    headOffice: row.headOffice,
    cnae: row.mainCnae,
    ...(cnaeByCode(row.mainCnae)?.description
      ? { cnaeText: cnaeByCode(row.mainCnae)!.description }
      : {}),
    state: row.state,
    city: row.cityName,
    cityCode: row.cityCode,
    district: row.district,
    postalCode: row.postalCode,
    street: row.street,
    number: row.number,
    openedAt: row.openedAt,
    capital: row.capital,
    size: row.size,
    simples: row.simples,
    mei: row.mei,
    phone: row.phone,
    emailDomain: row.emailDomain,
    latitude: row.latitude,
    longitude: row.longitude,
    geoPrecision: row.geoPrecision,
    ...(band ? { employeeBand: band } : {}),
    ...(annex ? { simplesAnnex: annex } : {}),
    ...(row.debtTotal && row.debtTotal > 0 ? { debtTotal: row.debtTotal } : {}),
    ...(row.debtFgts && row.debtFgts > 0 ? { debtFgts: row.debtFgts } : {}),
    ...(row.debtPrevidenciaria && row.debtPrevidenciaria > 0
      ? { debtPrevidenciaria: row.debtPrevidenciaria }
      : {}),
    ...(row.debtNaoPrevidenciaria && row.debtNaoPrevidenciaria > 0
      ? { debtNaoPrevidenciaria: row.debtNaoPrevidenciaria }
      : {}),
    website: listed(row.website) ?? null,
    instagram: listed(row.instagram) ?? null,
    linkedin: listed(row.linkedin) ?? null,
    facebook: listed(row.facebook) ?? null,
  };
}

function companyJoinOf(needsCompanyJoin: boolean): Prisma.Sql {
  return needsCompanyJoin
    ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"`
    : Prisma.sql`LEFT JOIN "cnpj_companies" c ON c."root" = e."root"`;
}

async function withTimeout<T>(db: ReadDb, timeoutMs: number, read: (tx: ReadDb) => Promise<T>): Promise<T> {
  const transactional = db as ReadDb & {
    $transaction?: (
      run: (tx: ReadDb) => Promise<T>,
      options?: { timeout?: number; maxWait?: number },
    ) => Promise<T>;
  };
  if (typeof transactional.$transaction !== "function") return read(db);
  return transactional.$transaction(
    async (tx) => {
      await (tx as Db).$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
      return read(tx);
    },
    { timeout: timeoutMs + 5_000, maxWait: 10_000 },
  );
}

export async function searchDescoberta(
  db: ReadDb,
  query: CnpjBaseQuery,
  cursor?: { openedAt: string | null; cnpj: string },
): Promise<{ items: DescobertaCompany[]; nextCursor: string | null }> {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const paged = cursor ? Prisma.sql`${where} AND ${cursorWhere(cursor)}` : where;
  const rows = await db.$queryRaw<DescobertaRow[]>`
    SELECT ${RESULT_COLUMNS}
    ${RESULT_JOINS(needsCompanyJoin)}
    WHERE ${paged}
    ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"
    LIMIT ${query.limit + 1}`;
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    items: page.map(companyToDto),
    nextCursor: hasMore && last ? encodeSearchCursor(last.openedAt, last.cnpj) : null,
  };
}

export async function countDescoberta(
  db: ReadDb,
  query: CnpjBaseQuery,
  timeoutMs = 15_000,
): Promise<{ total: number; exact: boolean }> {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  try {
    const rows = await withTimeout(db, timeoutMs, (tx) => tx.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*)::bigint AS total
      FROM "cnpj_establishments" e
      JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
      ${companyJoinOf(needsCompanyJoin)}
      WHERE ${where}`);
    return { total: Number(rows[0]?.total ?? 0), exact: true };
  } catch {
    return { total: 0, exact: false };
  }
}

export async function mapCountByState(db: ReadDb, query: CnpjBaseQuery) {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  return db.$queryRaw<{ state: string; count: bigint }[]>`
    SELECT e."state" AS state, COUNT(*)::bigint AS count
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    ${companyJoinOf(needsCompanyJoin)}
    WHERE ${where}
    GROUP BY e."state"
    ORDER BY count DESC`;
}

export async function mapCountByMunicipality(db: ReadDb, query: CnpjBaseQuery, bbox?: BBox) {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const bounded = bbox ? Prisma.sql`${where} AND ${bboxWhere(bbox)}` : where;
  return db.$queryRaw<
    { state: string; cityCode: string; city: string; latitude: number | null; longitude: number | null; count: bigint }[]
  >`
    SELECT e."state" AS state, e."cityCode" AS "cityCode", ci."name" AS city,
      MIN(${POINT_LAT}) AS latitude, MIN(${POINT_LNG}) AS longitude, COUNT(*)::bigint AS count
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    ${companyJoinOf(needsCompanyJoin)}
    ${GEO_JOINS}
    WHERE ${bounded}
    GROUP BY e."state", e."cityCode", ci."name"
    ORDER BY count DESC
    LIMIT 4000`;
}

export async function mapCountByGrid(
  db: ReadDb,
  query: CnpjBaseQuery,
  bbox: BBox,
  cellDegrees: number,
) {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  return db.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
    SELECT
      (FLOOR(${POINT_LAT} / ${cellDegrees}) * ${cellDegrees} + ${cellDegrees} / 2) AS latitude,
      (FLOOR(${POINT_LNG} / ${cellDegrees}) * ${cellDegrees} + ${cellDegrees} / 2) AS longitude,
      COUNT(*)::bigint AS count
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    ${companyJoinOf(needsCompanyJoin)}
    ${GEO_JOINS}
    WHERE ${where} AND ${bboxWhere(bbox)}
    GROUP BY 1, 2
    ORDER BY count DESC
    LIMIT 4000`;
}

export async function mapPoints(db: ReadDb, query: CnpjBaseQuery, bbox: BBox) {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const rows = await db.$queryRaw<DescobertaRow[]>`
    SELECT ${RESULT_COLUMNS}
    ${RESULT_JOINS(needsCompanyJoin)}
    WHERE ${where} AND ${bboxWhere(bbox)}
    ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"
    LIMIT ${query.limit + 1}`;
  const truncated = rows.length > query.limit;
  const page = truncated ? rows.slice(0, query.limit) : rows;
  return { items: page.map(companyToDto), truncated };
}

export async function radarCompanies(
  db: ReadDb,
  query: CnpjBaseQuery,
  origin: { latitude: number; longitude: number; radiusKm: number },
  timeoutMs = 15_000,
): Promise<{ count: number; countIsExact: boolean; nearest: Array<DescobertaCompany & { distanceKm: number }> }> {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere({
    ...query,
    radiusLat: origin.latitude,
    radiusLng: origin.longitude,
    radiusKm: origin.radiusKm,
  });
  const distance = Prisma.sql`6371 * acos(LEAST(1, GREATEST(-1,
    cos(radians(${origin.latitude})) * cos(radians(${POINT_LAT})) *
    cos(radians(${POINT_LNG}) - radians(${origin.longitude})) +
    sin(radians(${origin.latitude})) * sin(radians(${POINT_LAT}))
  )))`;
  const nearest = await db.$queryRaw<(DescobertaRow & { distanceKm: number })[]>`
    SELECT ${RESULT_COLUMNS}, ${distance} AS "distanceKm"
    ${RESULT_JOINS(needsCompanyJoin)}
    WHERE ${where}
    ORDER BY "distanceKm" ASC, e."cnpj"
    LIMIT ${query.limit}`;
  let count = nearest.length;
  let countIsExact = nearest.length < query.limit;
  if (!countIsExact) {
    try {
      const rows = await withTimeout(db, timeoutMs, (tx) => tx.$queryRaw<{ total: bigint }[]>`
        SELECT COUNT(*)::bigint AS total
        FROM "cnpj_establishments" e
        JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
        ${companyJoinOf(needsCompanyJoin)}
        ${GEO_JOINS}
        WHERE ${where}`);
      count = Number(rows[0]?.total ?? nearest.length);
      countIsExact = true;
    } catch {
      countIsExact = false;
    }
  }
  return {
    count,
    countIsExact,
    nearest: nearest.map((row) => ({ ...companyToDto(row), distanceKm: Number(row.distanceKm) })),
  };
}

export async function bestGeoPrecision(db: ReadDb): Promise<GeoPrecision> {
  const [cep, city] = await Promise.all([
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM "cep_geo"`,
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM "cnpj_city_geo"`,
  ]);
  if (Number(cep[0]?.n ?? 0) > 0) return "cep";
  if (Number(city[0]?.n ?? 0) > 0) return "municipality";
  return "none";
}

export async function descobertaGeoCoverage(db: ReadDb) {
  const [cityRows, cepRows, last, tuples] = await Promise.all([
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM "cnpj_city_geo"`,
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM "cep_geo"`,
    latestFinishedCnpjImport(db as Db),
    db.$queryRaw<{ n: number }[]>`
      SELECT reltuples::bigint AS n FROM pg_class WHERE relname = 'cnpj_establishments' LIMIT 1`,
  ]);
  const cityGeoRows = Number(cityRows[0]?.n ?? 0);
  const cepGeoRows = Number(cepRows[0]?.n ?? 0);
  const establishments = last?.rows ?? Number(tuples[0]?.n ?? 0);
  const currentPrecision: GeoPrecision = cepGeoRows > 0 ? "cep" : cityGeoRows > 0 ? "municipality" : "none";
  const empty = {
    establishments,
    withCep: 0,
    missingCep: 0,
    distinctCep: 0,
    withCityGeo: cityGeoRows === 0 ? 0 : establishments,
    withCepCentroid: 0,
    placeable: currentPrecision === "none" ? 0 : establishments,
    cityGeoRows,
    cepGeoRows,
    currentPrecision,
    exact: false,
  };
  try {
    const rows = await withTimeout(db, 45_000, (tx) => tx.$queryRaw<{
      withCep: bigint;
      missingCep: bigint;
      distinctCep: bigint;
      withCityGeo: bigint;
      withCepCentroid: bigint;
      placeable: bigint;
    }[]>`
      SELECT
        COUNT(*) FILTER (WHERE e."postalCode" IS NOT NULL AND length(e."postalCode") = 8) AS "withCep",
        COUNT(*) FILTER (WHERE e."postalCode" IS NULL OR e."postalCode" = '') AS "missingCep",
        COUNT(DISTINCT e."postalCode") FILTER (WHERE length(e."postalCode") = 8) AS "distinctCep",
        COUNT(*) FILTER (WHERE geo."code" IS NOT NULL) AS "withCityGeo",
        COUNT(*) FILTER (WHERE cep."cep" IS NOT NULL) AS "withCepCentroid",
        COUNT(*) FILTER (WHERE cep."lat" IS NOT NULL OR geo."lat" IS NOT NULL) AS placeable
      FROM "cnpj_establishments" e
      LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
      LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"`);
    const row = rows[0];
    if (!row) return empty;
    return {
      establishments,
      withCep: Number(row.withCep),
      missingCep: Number(row.missingCep),
      distinctCep: Number(row.distinctCep),
      withCityGeo: Number(row.withCityGeo),
      withCepCentroid: Number(row.withCepCentroid),
      placeable: Number(row.placeable),
      cityGeoRows,
      cepGeoRows,
      currentPrecision,
      exact: true,
    };
  } catch {
    return empty;
  }
}

export async function listDescobertaDatasets(db: ReadDb) {
  const [imports, last] = await Promise.all([
    db.$queryRaw<{ dataset: string; period: string; rows: number; finishedAt: Date | null; notes: string | null }[]>`
      SELECT DISTINCT ON ("dataset") "dataset", "period", "rows", "finishedAt", "notes"
      FROM "public_dataset_imports"
      ORDER BY "dataset", "startedAt" DESC`,
    latestFinishedCnpjImport(db as Db),
  ]);
  const datasets = imports.map((row) => ({
    dataset: row.dataset,
    period: row.period,
    rows: row.rows,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    notes: row.notes,
  }));
  if (last) {
    datasets.unshift({
      dataset: "receita-cnpj",
      period: last.month,
      rows: last.rows,
      finishedAt: last.finishedAt ? last.finishedAt.toISOString() : null,
      notes: last.states.includes("*") || last.states.length === 0 ? "all Brazil" : last.states.join(","),
    });
  }
  return datasets;
}

export async function listCitiesByState(db: ReadDb, state: string, query?: string, limit = 50) {
  const pattern = query?.trim() ? `%${query.trim().toLowerCase()}%` : null;
  if (pattern) {
    return db.$queryRaw<{ value: string; label: string }[]>`
      SELECT ci."name" || ' - ' || g."state" AS value, ci."name" || ' - ' || g."state" AS label
      FROM "cnpj_city_geo" g
      JOIN "cnpj_cities" ci ON ci."code" = g."code"
      WHERE g."state" = ${state} AND lower(ci."name") LIKE ${pattern}
      ORDER BY ci."name"
      LIMIT ${limit}`;
  }
  return db.$queryRaw<{ value: string; label: string }[]>`
    SELECT ci."name" || ' - ' || g."state" AS value, ci."name" || ' - ' || g."state" AS label
    FROM "cnpj_city_geo" g
    JOIN "cnpj_cities" ci ON ci."code" = g."code"
    WHERE g."state" = ${state}
    ORDER BY ci."name"
    LIMIT ${limit}`;
}

export async function listNatureCodes(db: ReadDb, query?: string, limit = 50) {
  const pattern = query?.trim() ? `%${query.trim().toLowerCase()}%` : null;
  if (pattern) {
    return db.$queryRaw<{ value: string; label: string }[]>`
      SELECT "code" AS value, "code" || ' — ' || "description" AS label
      FROM "cnpj_nature_codes"
      WHERE lower("description") LIKE ${pattern} OR "code" LIKE ${query!.replace(/\D/g, "") + "%"}
      ORDER BY "code"
      LIMIT ${limit}`;
  }
  return db.$queryRaw<{ value: string; label: string }[]>`
    SELECT "code" AS value, "code" || ' — ' || "description" AS label
    FROM "cnpj_nature_codes"
    ORDER BY "code"
    LIMIT ${limit}`;
}

export async function listPartnerQualifications(db: ReadDb, query?: string, limit = 50) {
  const pattern = query?.trim() ? `%${query.trim().toLowerCase()}%` : null;
  if (pattern) {
    return db.$queryRaw<{ value: string; label: string }[]>`
      SELECT "code" AS value, "code" || ' — ' || "description" AS label
      FROM "cnpj_partner_qualifications"
      WHERE lower("description") LIKE ${pattern} OR "code" LIKE ${query!.replace(/\D/g, "") + "%"}
      ORDER BY "code"
      LIMIT ${limit}`;
  }
  return db.$queryRaw<{ value: string; label: string }[]>`
    SELECT "code" AS value, "code" || ' — ' || "description" AS label
    FROM "cnpj_partner_qualifications"
    ORDER BY "code"
    LIMIT ${limit}`;
}

/** Upserts a batch of CEP centroids. */
export async function upsertCepGeo(
  db: Db,
  rows: { cep: string; lat: number; lng: number; city: string | null; state: string | null; source: string }[],
) {
  if (rows.length === 0) return 0;
  const column = <T, K extends keyof T>(items: T[], key: K) => items.map((item) => item[key]);
  return db.$executeRaw`
    INSERT INTO "cep_geo" ("cep", "lat", "lng", "city", "state", "source", "importedAt")
    SELECT t."cep", t."lat", t."lng", t."city", t."state", t."source", now()
    FROM unnest(
      ${column(rows, "cep")}::text[], ${column(rows, "lat")}::float8[], ${column(rows, "lng")}::float8[],
      ${column(rows, "city")}::text[], ${column(rows, "state")}::text[], ${column(rows, "source")}::text[]
    ) AS t("cep", "lat", "lng", "city", "state", "source")
    ON CONFLICT ("cep") DO UPDATE SET
      "lat" = EXCLUDED."lat", "lng" = EXCLUDED."lng",
      "city" = EXCLUDED."city", "state" = EXCLUDED."state",
      "source" = EXCLUDED."source", "importedAt" = now()`;
}

export type { CompanyBaseFilter };
