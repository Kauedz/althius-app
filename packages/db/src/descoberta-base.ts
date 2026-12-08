import type {
  BBox,
  CompanyBaseFilter,
  DescobertaCompany,
  GeoPrecision,
  TrafficBand,
  WebTech,
} from "@althius/contracts";
import { employeeBandOf, simplesAnnexOf } from "@althius/contracts";
import { cnaeByCode } from "@althius/contracts/cnae-catalog";
import { escapeSearchWildcards } from "@althius/core";
import type { CnpjBaseQuery } from "./cnpj-base.js";
import {
  buildCnpjBaseWhere,
  geoCityPrefilter,
  isDebtPositiveQuery,
  latestFinishedCnpjImport,
} from "./cnpj-base.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { Prisma } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "$executeRaw" | "$queryRaw">;
type ReadDb = Pick<PrismaClient, "$queryRaw">;

const POINT_LAT = Prisma.sql`COALESCE(cep."lat", geo."lat")`;
const POINT_LNG = Prisma.sql`COALESCE(cep."lng", geo."lng")`;
const POINT_PRECISION = Prisma.sql`CASE
  WHEN cep."lat" IS NOT NULL THEN 'cep'
  WHEN geo."lat" IS NOT NULL THEN 'municipality'
  ELSE 'none'
END`;

/** Street-number coordinates from the offline OSM geocoder (São Paulo capital first); results only. */
const ADDRESS_JOIN = Prisma.sql`LEFT JOIN "cnpj_geocodes" gc ON gc."cnpj" = e."cnpj"`;

const GEO_JOINS = Prisma.sql`
  LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
  LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"`;

const RESULT_COLUMNS = Prisma.sql`
  e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae",
  e."state", e."cityCode", e."street", e."number", e."district",
  e."postalCode", e."phone", e."emailDomain",
  ci."name" AS "cityName",
  c."legalName", c."size", c."capital", c."simples", c."mei",
  COALESCE(gc."lat", ${POINT_LAT}) AS "latitude",
  COALESCE(gc."lng", ${POINT_LNG}) AS "longitude",
  CASE WHEN gc."lat" IS NOT NULL THEN 'address' ELSE ${POINT_PRECISION} END AS "geoPrecision",
  en."website", en."instagram", en."linkedin", en."facebook",
  ws."trafficBand", ws."techs",
  d."total" AS "debtTotal", d."fgts" AS "debtFgts",
  d."previdenciaria" AS "debtPrevidenciaria", d."naoPrevidenciaria" AS "debtNaoPrevidenciaria"`;

/**
 * The narrow first phase of a map, radar or corridor query: only the establishment, its company when a filter needs
 * it, and the coordinates. The (city, CNAE) geo indexes carry the CEP, so this reads no table rows for the usual
 * filters; the full rows are read afterwards for the page only ({@link HYDRATE_JOINS}).
 */
const KEY_JOINS = (needsCompanyJoin: boolean) => Prisma.sql`
  FROM "cnpj_establishments" e
  ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
  ${GEO_JOINS}`;

/** The second phase: full rows for the keys a first phase kept, as `page p`. */
const HYDRATE_JOINS = Prisma.sql`
  FROM page p
  JOIN "cnpj_establishments" e ON e."cnpj" = p."cnpj"
  JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
  LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
  ${GEO_JOINS}
  ${ADDRESS_JOIN}
  LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
  LEFT JOIN "company_web_signals" ws ON ws."cnpj" = e."cnpj"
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
  trafficBand?: TrafficBand | null;
  techs?: WebTech[] | null;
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

function cursorWhere(
  cursor: { openedAt: string | null; cnpj: string },
  reverse = false,
): Prisma.Sql {
  if (reverse) {
    if (cursor.openedAt !== null) {
      return Prisma.sql`(
        e."openedAt" > ${cursor.openedAt}
        OR (e."openedAt" = ${cursor.openedAt} AND e."cnpj" < ${cursor.cnpj})
      )`;
    }
    return Prisma.sql`(
      (e."openedAt" IS NULL AND e."cnpj" < ${cursor.cnpj})
      OR e."openedAt" IS NOT NULL
    )`;
  }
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
  return Prisma.sql`${geoCityPrefilter(bbox)}
    AND ${POINT_LAT} IS NOT NULL
    AND ${POINT_LAT} BETWEEN ${bbox.south} AND ${bbox.north}
    AND ${POINT_LNG} BETWEEN ${bbox.west} AND ${bbox.east}`;
}

export function companyToDto(row: DescobertaRow): DescobertaCompany {
  const band = employeeBandOf(row.size, row.mei, row.mainCnae);
  const annex = simplesAnnexOf(row.mainCnae);
  const listed = (value: string | null | undefined) =>
    value && value.length > 0 ? value : undefined;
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
    ...(row.trafficBand ? { trafficBand: row.trafficBand } : {}),
    ...(row.techs && row.techs.length > 0 ? { techs: row.techs } : {}),
  };
}

async function withTimeout<T>(
  db: ReadDb,
  timeoutMs: number,
  read: (tx: ReadDb) => Promise<T>,
  workMem?: string,
  lookupsOnly = false,
): Promise<T> {
  const transactional = db as ReadDb & {
    $transaction?: (
      run: (tx: ReadDb) => Promise<T>,
      options?: { timeout?: number; maxWait?: number },
    ) => Promise<T>;
  };
  if (typeof transactional.$transaction !== "function") return read(db);
  return transactional.$transaction(
    async (tx) => {
      await (tx as Db)
        .$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true), set_config('jit', 'off', true)`;
      if (workMem) {
        // Enough memory for an exact bitmap (a lossy one rereads whole pages), and no parallel workers: the
        // database container's shared memory is too small for a shared bitmap of that size.
        await (tx as Db)
          .$queryRaw`SELECT set_config('work_mem', ${workMem}, true), set_config('max_parallel_workers_per_gather', '0', true)`;
      }
      if (lookupsOnly) {
        // A page of a few thousand keys joins by primary key; with more work_mem the planner would rather hash
        // whole tables (27M companies) than look each one up.
        await (tx as Db)
          .$queryRaw`SELECT set_config('enable_hashjoin', 'off', true), set_config('enable_mergejoin', 'off', true)`;
      }
      return read(tx);
    },
    { timeout: timeoutMs + 5_000, maxWait: 10_000 },
  );
}

/** How long a search page or a count may take before the caller hears it was too slow. */
export const DESCOBERTA_SEARCH_TIMEOUT_MS = 15_000;
/** Counts stop here: past it the list says "10.000+" rather than scanning the whole base. */
export const DESCOBERTA_COUNT_CAP = 10_000;

export class DescobertaTimeoutError extends Error {
  constructor() {
    super("The company base took too long to answer this search.");
    this.name = "DescobertaTimeoutError";
  }
}

function isStatementTimeout(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ""}` : "";
  return /57014|statement timeout|Transaction already closed|expired transaction/i.test(text);
}

type SearchBranch = {
  cnaeMode?: "main" | "secondary";
  domainMode?: "emailDomain" | "enrichmentWebsite";
};

function searchBranches(query: CnpjBaseQuery): SearchBranch[] {
  const cnaeModes: Array<"main" | "secondary" | undefined> =
    query.cnaes.length > 0 && query.anyCnae ? ["main", "secondary"] : [undefined];
  const domainModes: Array<"emailDomain" | "enrichmentWebsite" | undefined> = query.domainKey
    ? ["emailDomain", "enrichmentWebsite"]
    : [undefined];
  const branches: SearchBranch[] = [];
  for (const cnaeMode of cnaeModes) {
    for (const domainMode of domainModes) {
      branches.push({ cnaeMode, domainMode });
    }
  }
  return branches;
}

const BROAD_DOMAIN_PROBE_OFFSET = 5_000;
const BROAD_DOMAIN_PROBE_TIMEOUT_MS = 1_500;

async function isBroadEmailDomain(db: ReadDb, domainKey: string): Promise<boolean> {
  const pattern = `%${escapeSearchWildcards(domainKey)}%`;
  try {
    const rows = await withTimeout(
      db,
      BROAD_DOMAIN_PROBE_TIMEOUT_MS,
      (tx) => tx.$queryRaw<{ dense: number }[]>`
        SELECT 1 AS dense
        FROM "cnpj_establishments" e
        WHERE e."emailDomain" IS NOT NULL AND lower(e."emailDomain") LIKE ${pattern}
        OFFSET ${BROAD_DOMAIN_PROBE_OFFSET}
        LIMIT 1`,
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

function searchPageSql(
  query: CnpjBaseQuery,
  cursor: { openedAt: string | null; cnpj: string } | undefined,
  options: { bypassDomainTrgm?: boolean; reverseOrder?: boolean } = {},
): { pageSql: Prisma.Sql; workMem?: string } {
  const limitPlusOne = query.limit + 1;
  const reverse = options.reverseOrder === true;
  const orderE = reverse
    ? Prisma.sql`ORDER BY e."openedAt" ASC NULLS FIRST, e."cnpj" DESC`
    : Prisma.sql`ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"`;
  const orderK = reverse
    ? Prisma.sql`ORDER BY k."openedAt" ASC NULLS FIRST, k."cnpj" DESC`
    : Prisma.sql`ORDER BY k."openedAt" DESC NULLS LAST, k."cnpj"`;
  const branches = searchBranches(query);
  const selectBranch = (branch: SearchBranch, withOpenedAt: boolean) => {
    const { where, needsCompanyJoin } = buildCnpjBaseWhere(query, {
      ...branch,
      ...(branch.domainMode === "emailDomain" && options.bypassDomainTrgm
        ? { bypassDomainTrgm: true }
        : {}),
    });
    const paged = cursor ? Prisma.sql`${where} AND ${cursorWhere(cursor, reverse)}` : where;
    return Prisma.sql`
      SELECT ${withOpenedAt ? Prisma.sql`e."cnpj", e."openedAt"` : Prisma.sql`e."cnpj"`}
      FROM "cnpj_establishments" e
      ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
      WHERE ${paged}
      ${orderE}
      LIMIT ${limitPlusOne}`;
  };
  if (branches.length === 1) {
    return { pageSql: selectBranch(branches[0]!, false) };
  }
  // Each branch uses its own index (mainCnae btree, secondaryCnaes GIN, emailDomain partial trgm, or PK lookup)
  // and stops after limit + 1 rows; top-K of a union equals top-K of the union of per-branch top-Ks.
  const selects = branches.map((branch) => Prisma.sql`(${selectBranch(branch, true)})`);
  return {
    pageSql: Prisma.sql`
      SELECT k."cnpj" FROM (
        ${Prisma.join(selects, "\n        UNION\n        ")}
      ) k
      ${orderK}
      LIMIT ${limitPlusOne}`,
    workMem: "64MB",
  };
}

/**
 * One page, newest first (or oldest first for positive PGFN debt queries, because brand-new establishments
 * almost never have active tax debt yet and walking `openedAt DESC` times out before hitting debtors). The page
 * is picked from the establishments alone (and the company row only when a filter needs it), and only those rows
 * are joined to cities, coordinates, enrichment and debts.
 */
export async function searchDescoberta(
  db: ReadDb,
  query: CnpjBaseQuery,
  cursor?: { openedAt: string | null; cnpj: string },
  timeoutMs = DESCOBERTA_SEARCH_TIMEOUT_MS,
): Promise<{ items: DescobertaCompany[]; nextCursor: string | null }> {
  const bypassDomainTrgm = query.domainKey ? await isBroadEmailDomain(db, query.domainKey) : false;
  const reverseOrder = isDebtPositiveQuery(query);
  const { pageSql, workMem } = searchPageSql(query, cursor, { bypassDomainTrgm, reverseOrder });
  const outerOrder = reverseOrder
    ? Prisma.sql`ORDER BY e."openedAt" ASC NULLS FIRST, e."cnpj" DESC`
    : Prisma.sql`ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"`;
  let rows: DescobertaRow[];
  try {
    rows = await withTimeout(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<DescobertaRow[]>`
      WITH page AS MATERIALIZED (
        ${pageSql}
      )
      SELECT ${RESULT_COLUMNS}
      FROM page p
      JOIN "cnpj_establishments" e ON e."cnpj" = p."cnpj"
      JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
      LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
      ${GEO_JOINS}
      ${ADDRESS_JOIN}
      LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
      LEFT JOIN "company_web_signals" ws ON ws."cnpj" = e."cnpj"
      LEFT JOIN "pgfn_debts" d ON d."cnpj" = e."cnpj"
      ${outerOrder}`,
      workMem,
    );
  } catch (error) {
    if (isStatementTimeout(error)) throw new DescobertaTimeoutError();
    throw error;
  }
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    items: page.map(companyToDto),
    nextCursor: hasMore && last ? encodeSearchCursor(last.openedAt, last.cnpj) : null,
  };
}

/**
 * How many companies match: exact up to {@link DESCOBERTA_COUNT_CAP}, "at least the cap" past it, and the
 * planner's estimate when even the capped count is too slow.
 */
export async function countDescoberta(
  db: ReadDb,
  query: CnpjBaseQuery,
  timeoutMs = 2_500,
  cap = DESCOBERTA_COUNT_CAP,
): Promise<{ total: number; exact: boolean; atLeast?: boolean }> {
  const branches = searchBranches(query);
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const from = Prisma.sql`FROM "cnpj_establishments" e
      ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
      WHERE ${where}`;
  const cappedSql =
    branches.length === 1
      ? Prisma.sql`SELECT 1 ${from} LIMIT ${cap + 1}`
      : Prisma.sql`
          SELECT k."cnpj" FROM (
            ${Prisma.join(
              branches.map((branch) => {
                const part = buildCnpjBaseWhere(query, branch);
                return Prisma.sql`(
                  SELECT e."cnpj"
                  FROM "cnpj_establishments" e
                  ${part.needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
                  WHERE ${part.where}
                  LIMIT ${cap + 1}
                )`;
              }),
              "\n            UNION\n            ",
            )}
          ) k
          LIMIT ${cap + 1}`;
  try {
    const rows = await withTimeout(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*)::bigint AS total FROM (${cappedSql}) capped`,
      branches.length > 1 ? "64MB" : undefined,
    );
    const total = Number(rows[0]?.total ?? 0);
    return total > cap ? { total: cap, exact: false, atLeast: true } : { total, exact: true };
  } catch {
    try {
      const plan = await withTimeout(
        db,
        1_500,
        (tx) => tx.$queryRaw<{ "QUERY PLAN": [{ Plan: { "Plan Rows": number } }] }[]>`
        EXPLAIN (FORMAT JSON) SELECT 1 ${from}`,
      );
      const estimate = Math.round(plan[0]?.["QUERY PLAN"]?.[0]?.Plan?.["Plan Rows"] ?? 0);
      return { total: estimate, exact: false };
    } catch {
      return { total: 0, exact: false };
    }
  }
}

/** How long a map or dashboard aggregate may take before the caller hears it was too slow. */
export const DESCOBERTA_AGGREGATE_TIMEOUT_MS = 8_000;

/**
 * The map's precomputed counts: per municipality and CEP, how many establishments there are in all, head offices,
 * private companies, and private head offices. A map with only those filters (the defaults) reads this small table
 * instead of scanning the registry; any other filter falls back to the live query.
 */
const MAP_COUNTED_KEYS = new Set([
  "anyCnae",
  "state",
  "states",
  "headOffice",
  "legalNatureKind",
  "situations",
  "knownRoots",
  "limit",
]);

const MAP_CNAE_COUNTED_KEYS = new Set([...MAP_COUNTED_KEYS, "cnaes"]);

const MAP_COUNT_COLUMNS = {
  base: {
    all: Prisma.sql`m."n"`,
    hq: Prisma.sql`m."nHq"`,
    priv: Prisma.sql`m."nPriv"`,
    hqPriv: Prisma.sql`m."nHqPriv"`,
    branch: Prisma.sql`(m."n" - m."nHq")`,
    branchPriv: Prisma.sql`(m."nPriv" - m."nHqPriv")`,
  },
  main: {
    all: Prisma.sql`m."nMain"`,
    hq: Prisma.sql`m."nMainHq"`,
    priv: Prisma.sql`m."nMainPriv"`,
    hqPriv: Prisma.sql`m."nMainHqPriv"`,
    branch: Prisma.sql`(m."nMain" - m."nMainHq")`,
    branchPriv: Prisma.sql`(m."nMainPriv" - m."nMainHqPriv")`,
  },
  any: {
    all: Prisma.sql`m."nAny"`,
    hq: Prisma.sql`m."nAnyHq"`,
    priv: Prisma.sql`m."nAnyPriv"`,
    hqPriv: Prisma.sql`m."nAnyHqPriv"`,
    branch: Prisma.sql`(m."nAny" - m."nAnyHq")`,
    branchPriv: Prisma.sql`(m."nAnyPriv" - m."nAnyHqPriv")`,
  },
} as const;

/** The count column expression for head-office and legal-nature filters alone. */
function mapCountExpr(family: keyof typeof MAP_COUNT_COLUMNS, query: CnpjBaseQuery): Prisma.Sql {
  const cols = MAP_COUNT_COLUMNS[family];
  const privada = query.legalNatureKind === "privada";
  if (query.headOffice === true) return privada ? cols.hqPriv : cols.hq;
  if (query.headOffice === false) return privada ? cols.branchPriv : cols.branch;
  return privada ? cols.priv : cols.all;
}

/** The count column for the head-office and legal-nature filters alone; any other filter is left to the caller. */
function mapBaseColumn(query: CnpjBaseQuery): Prisma.Sql {
  return mapCountExpr("base", query);
}

function supportsPrecomputedMapFilters(query: CnpjBaseQuery, allowedKeys: ReadonlySet<string>) {
  for (const [key, value] of Object.entries(query)) {
    if (allowedKeys.has(key)) continue;
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    return false;
  }
  if (query.situations && query.situations.length > 0 && !query.situations.includes("02")) {
    return false;
  }
  return !query.legalNatureKind || query.legalNatureKind === "privada";
}

/**
 * The exact count column for this query, or null when a filter is not precomputed. The workspace's own companies
 * (`knownRoots`) are not subtracted: a cluster is off by at most the few the workspace already has.
 */
export function mapCountColumn(query: CnpjBaseQuery): Prisma.Sql | null {
  if (!supportsPrecomputedMapFilters(query, MAP_COUNTED_KEYS)) return null;
  return mapCountExpr("base", query);
}

/**
 * The precomputed CNAE count column for this query, or null when no CNAE filter or an unsupported filter is active.
 * Primary-only queries and single-CNAE `any` queries are exact; multi-CNAE `any` queries sum per-CNAE municipality
 * counts (a company holding two selected CNAEs can appear in both buckets, acceptable for map clusters).
 */
export function mapCnaeCountColumn(query: CnpjBaseQuery): Prisma.Sql | null {
  if (query.cnaes.length === 0) return null;
  if (!supportsPrecomputedMapFilters(query, MAP_CNAE_COUNTED_KEYS)) return null;
  return mapCountExpr(query.anyCnae ? "any" : "main", query);
}

function requestedStates(query: CnpjBaseQuery): string[] {
  return [...new Set([...(query.state ? [query.state] : []), ...(query.states ?? [])])];
}

function mapStatesWhere(query: CnpjBaseQuery): Prisma.Sql {
  const states = requestedStates(query);
  return states.length > 0 ? Prisma.sql`m."state" = ANY(${states}::text[])` : Prisma.sql`TRUE`;
}

function mapBBoxWhere(bbox: BBox | undefined): Prisma.Sql {
  if (!bbox) return Prisma.sql`m."lat" IS NOT NULL`;
  return Prisma.sql`m."lat" BETWEEN ${bbox.south} AND ${bbox.north}
    AND m."lng" BETWEEN ${bbox.west} AND ${bbox.east}`;
}

let mapCountsReady: { at: number; ready: boolean } | null = null;
let cnaeMapCountsCache: { at: number; loaded: Set<string>; allReady: boolean } | null = null;

/** Whether the precomputed counts are filled (checked at most every ten minutes). */
async function hasMapCounts(db: ReadDb): Promise<boolean> {
  if (mapCountsReady && Date.now() - mapCountsReady.at < 10 * 60_000) return mapCountsReady.ready;
  try {
    const rows = await db.$queryRaw<{ ready: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM "cnpj_map_counts") AS ready`;
    mapCountsReady = { at: Date.now(), ready: rows[0]?.ready === true };
  } catch {
    mapCountsReady = { at: Date.now(), ready: false };
  }
  return mapCountsReady.ready;
}

/**
 * Whether `cnpj_map_cnae_counts` covers every state this query needs (checked at most every ten minutes).
 * Partial state-by-state loads serve the loaded states immediately while unloaded states and Brazil-wide queries
 * keep falling back to the live registry instead of silently returning zeros.
 */
async function cnaeMapCountsReadyFor(db: ReadDb, query: CnpjBaseQuery): Promise<boolean> {
  if (!cnaeMapCountsCache || Date.now() - cnaeMapCountsCache.at >= 10 * 60_000) {
    try {
      const stateRows = await db.$queryRaw<{ state: string }[]>`
        SELECT DISTINCT "state" FROM "cnpj_map_cnae_counts"`;
      const loaded = new Set(stateRows.map((row) => row.state));
      let allReady = false;
      if (loaded.size > 0) {
        const loadedList = [...loaded];
        const check = await db.$queryRaw<{ ready: boolean }[]>`
          SELECT NOT EXISTS (
            SELECT 1 FROM "cnpj_city_geo" g
            WHERE g."state" IS NOT NULL AND g."state" <> '' AND NOT (g."state" = ANY(${loadedList}::text[]))
          ) AS ready`;
        allReady = check[0]?.ready === true;
      }
      cnaeMapCountsCache = { at: Date.now(), loaded, allReady };
    } catch {
      cnaeMapCountsCache = { at: Date.now(), loaded: new Set(), allReady: false };
    }
  }
  const states = requestedStates(query);
  if (states.length === 0) return cnaeMapCountsCache.allReady;
  return states.every((state) => cnaeMapCountsCache!.loaded.has(state));
}

/** Test hook: forget whether the precomputed counts were found. */
export function resetMapCountsCache() {
  mapCountsReady = null;
  cnaeMapCountsCache = null;
}

/** Runs a bulk refresh transactionally (atomic for concurrent readers, safe for small container shm). */
async function inRefreshTransaction<T>(
  db: Db,
  workMem: string,
  run: (tx: Db) => Promise<T>,
): Promise<T> {
  const transactional = db as Db & {
    $transaction?: (
      fn: (tx: Db) => Promise<T>,
      options?: { timeout?: number; maxWait?: number },
    ) => Promise<T>;
  };
  const configure = async (tx: Db) => {
    await tx.$queryRaw`
      SELECT set_config('statement_timeout', '0', true),
        set_config('work_mem', ${workMem}, true),
        set_config('max_parallel_workers_per_gather', '0', true)`;
    return run(tx);
  };
  if (typeof transactional.$transaction !== "function") return configure(db);
  return transactional.$transaction(configure, { timeout: 30 * 60_000, maxWait: 30_000 });
}

/**
 * Rebuilds the precomputed map counts from the registry inside one transaction (no empty-table window for readers,
 * and DELETE instead of TRUNCATE so althius_app can run it). Run after an establishments import.
 */
export async function refreshCnpjMapCounts(db: Db): Promise<number> {
  const rows = await inRefreshTransaction(db, "256MB", async (tx) => {
    await tx.$executeRaw`DELETE FROM "cnpj_map_counts"`;
    return tx.$executeRaw`
      INSERT INTO "cnpj_map_counts" ("cityCode", "cep", "state", "lat", "lng", "n", "nHq", "nPriv", "nHqPriv")
      ${MAP_COUNTS_SELECT}`;
  });
  mapCountsReady = null;
  return rows;
}

const MAP_COUNTS_SELECT = Prisma.sql`
    SELECT e."cityCode", COALESCE(cep."cep", ''), MIN(e."state"),
      COALESCE(MIN(cep."lat"), MIN(geo."lat")), COALESCE(MIN(cep."lng"), MIN(geo."lng")),
      COUNT(*)::int,
      (COUNT(*) FILTER (WHERE e."headOffice"))::int,
      (COUNT(*) FILTER (WHERE ln."code" LIKE '2%'))::int,
      (COUNT(*) FILTER (WHERE e."headOffice" AND ln."code" LIKE '2%'))::int
    FROM "cnpj_establishments" e
    LEFT JOIN "cnpj_legal_natures" ln ON ln."root" = e."root"
    LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"
    LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
    GROUP BY e."cityCode", COALESCE(cep."cep", '')`;

/**
 * Rebuilds precomputed per-CNAE municipality counts one state at a time. Each state replaces its own rows inside one
 * transaction (no empty-table window, small work_mem/temp footprint, compatible with althius_app without TRUNCATE).
 */
export async function refreshCnpjMapCnaeCounts(
  db: Db,
  options: { states?: string[] | undefined; log?: ((message: string) => void) | undefined } = {},
): Promise<{ states: number; rows: number }> {
  const requested = [
    ...new Set(
      (options.states ?? [])
        .map((state) => state.trim().toUpperCase())
        .filter((state) => state.length > 0 && state !== "*"),
    ),
  ];
  const fullRefresh = requested.length === 0;
  const states = fullRefresh
    ? (
        await db.$queryRaw<{ state: string }[]>`
          SELECT DISTINCT "state" FROM "cnpj_establishments"
          WHERE "state" IS NOT NULL AND "state" <> ''
          ORDER BY "state"`
      ).map((row) => row.state)
    : requested;

  let totalRows = 0;
  for (const state of states) {
    const inserted = await inRefreshTransaction(db, "128MB", async (tx) => {
      await tx.$executeRaw`DELETE FROM "cnpj_map_cnae_counts" WHERE "state" = ${state}`;
      return tx.$executeRaw`
        INSERT INTO "cnpj_map_cnae_counts" (
          "cnae", "state", "cityCode", "lat", "lng",
          "nMain", "nMainHq", "nMainPriv", "nMainHqPriv",
          "nAny", "nAnyHq", "nAnyPriv", "nAnyHqPriv"
        )
        WITH base AS (
          SELECT e."cityCode", e."state", e."mainCnae", e."secondaryCnaes", e."headOffice",
            (ln."code" LIKE '2%') IS TRUE AS "isPriv"
          FROM "cnpj_establishments" e
          LEFT JOIN "cnpj_legal_natures" ln ON ln."root" = e."root"
          WHERE e."state" = ${state}
        ),
        expanded AS (
          SELECT b."mainCnae" AS "cnae", b."state", b."cityCode", TRUE AS "isMain", b."headOffice", b."isPriv"
          FROM base b
          WHERE b."mainCnae" IS NOT NULL AND b."mainCnae" <> ''
          UNION ALL
          SELECT sec."cnae", b."state", b."cityCode", FALSE AS "isMain", b."headOffice", b."isPriv"
          FROM base b
          CROSS JOIN LATERAL (
            SELECT DISTINCT s AS "cnae"
            FROM unnest(b."secondaryCnaes") AS s
            WHERE s IS NOT NULL AND s <> '' AND s <> b."mainCnae"
          ) sec
        ),
        agg AS (
          SELECT "cnae", "state", "cityCode",
            (COUNT(*) FILTER (WHERE "isMain"))::int AS "nMain",
            (COUNT(*) FILTER (WHERE "isMain" AND "headOffice"))::int AS "nMainHq",
            (COUNT(*) FILTER (WHERE "isMain" AND "isPriv"))::int AS "nMainPriv",
            (COUNT(*) FILTER (WHERE "isMain" AND "headOffice" AND "isPriv"))::int AS "nMainHqPriv",
            COUNT(*)::int AS "nAny",
            (COUNT(*) FILTER (WHERE "headOffice"))::int AS "nAnyHq",
            (COUNT(*) FILTER (WHERE "isPriv"))::int AS "nAnyPriv",
            (COUNT(*) FILTER (WHERE "headOffice" AND "isPriv"))::int AS "nAnyHqPriv"
          FROM expanded
          GROUP BY "cnae", "state", "cityCode"
        )
        SELECT a."cnae", a."state", a."cityCode", geo."lat", geo."lng",
          a."nMain", a."nMainHq", a."nMainPriv", a."nMainHqPriv",
          a."nAny", a."nAnyHq", a."nAnyPriv", a."nAnyHqPriv"
        FROM agg a
        LEFT JOIN "cnpj_city_geo" geo ON geo."code" = a."cityCode"`;
    });
    totalRows += Number(inserted);
    options.log?.(`cnpj_map_cnae_counts ${state}: ${Number(inserted)} rows`);
  }

  if (fullRefresh && states.length > 0) {
    await db.$executeRaw`
      DELETE FROM "cnpj_map_cnae_counts" WHERE NOT ("state" = ANY(${states}::text[]))`;
  }
  cnaeMapCountsCache = null;
  return { states: states.length, rows: totalRows };
}

/**
 * Removes street-number geocode rows whose CNPJ is no longer in the active establishments base.
 * Compatible with `althius_app` (no TRUNCATE); run after a monthly Receita sweep.
 */
export async function pruneStaleCnpjGeocodes(db: Db): Promise<number> {
  const deleted = await db.$executeRaw`
    DELETE FROM "cnpj_geocodes" g
    WHERE NOT EXISTS (SELECT 1 FROM "cnpj_establishments" e WHERE e."cnpj" = g."cnpj")`;
  return Number(deleted);
}

/**
 * Below this bbox span (about 55 km tall, intra-city zoom), a CNAE-filtered grid reads CEP centroids instead of
 * municipality centroids so dense cities like São Paulo keep neighbourhood distribution and never go blank on pan.
 */
const CNAE_GRID_MUNICIPALITY_MIN_SPAN_DEG = 0.5;

async function aggregate<T>(db: ReadDb, timeoutMs: number, read: (tx: ReadDb) => Promise<T>) {
  try {
    return await withTimeout(db, timeoutMs, read, "64MB");
  } catch (error) {
    if (isStatementTimeout(error)) throw new DescobertaTimeoutError();
    throw error;
  }
}

export async function mapCountByState(
  db: ReadDb,
  query: CnpjBaseQuery,
  timeoutMs = DESCOBERTA_AGGREGATE_TIMEOUT_MS,
) {
  const column = mapCountColumn(query);
  if (column && (await hasMapCounts(db))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ state: string; count: bigint }[]>`
      SELECT m."state" AS state, SUM(${column})::bigint AS count
      FROM "cnpj_map_counts" m
      WHERE ${mapStatesWhere(query)}
      GROUP BY m."state"
      HAVING SUM(${column}) > 0
      ORDER BY count DESC`,
    );
  }
  const cnaeColumn = mapCnaeCountColumn(query);
  if (cnaeColumn && (await cnaeMapCountsReadyFor(db, query))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ state: string; count: bigint }[]>`
      SELECT m."state" AS state, SUM(${cnaeColumn})::bigint AS count
      FROM "cnpj_map_cnae_counts" m
      WHERE m."cnae" = ANY(${query.cnaes}::text[]) AND ${mapStatesWhere(query)}
      GROUP BY m."state"
      HAVING SUM(${cnaeColumn}) > 0
      ORDER BY count DESC`,
    );
  }
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  return aggregate(
    db,
    timeoutMs,
    (tx) => tx.$queryRaw<{ state: string; count: bigint }[]>`
    SELECT e."state" AS state, COUNT(*)::bigint AS count
    FROM "cnpj_establishments" e
    ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
    WHERE ${where}
    GROUP BY e."state"
    ORDER BY count DESC`,
  );
}

export async function mapCountByMunicipality(
  db: ReadDb,
  query: CnpjBaseQuery,
  bbox?: BBox,
  timeoutMs = DESCOBERTA_AGGREGATE_TIMEOUT_MS,
) {
  const column = mapCountColumn(query);
  if (column && (await hasMapCounts(db))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<
        {
          state: string;
          cityCode: string;
          city: string;
          latitude: number | null;
          longitude: number | null;
          count: bigint;
        }[]
      >`
      SELECT x."state" AS state, x."cityCode" AS "cityCode", ci."name" AS city,
        COALESCE(geo."lat", x."lat") AS latitude, COALESCE(geo."lng", x."lng") AS longitude, x."count" AS count
      FROM (
        SELECT m."cityCode", MIN(m."state") AS "state", SUM(${column})::bigint AS "count",
          AVG(m."lat") AS "lat", AVG(m."lng") AS "lng"
        FROM "cnpj_map_counts" m
        WHERE ${mapStatesWhere(query)} AND ${mapBBoxWhere(bbox)}
        GROUP BY m."cityCode"
        HAVING SUM(${column}) > 0
        ORDER BY 3 DESC
        LIMIT 4000
      ) x
      JOIN "cnpj_cities" ci ON ci."code" = x."cityCode"
      LEFT JOIN "cnpj_city_geo" geo ON geo."code" = x."cityCode"
      ORDER BY x."count" DESC`,
    );
  }
  const cnaeColumn = mapCnaeCountColumn(query);
  if (cnaeColumn && (await cnaeMapCountsReadyFor(db, query))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<
        {
          state: string;
          cityCode: string;
          city: string;
          latitude: number | null;
          longitude: number | null;
          count: bigint;
        }[]
      >`
      SELECT x."state" AS state, x."cityCode" AS "cityCode", ci."name" AS city,
        COALESCE(geo."lat", x."lat") AS latitude, COALESCE(geo."lng", x."lng") AS longitude, x."count" AS count
      FROM (
        SELECT m."cityCode", MIN(m."state") AS "state", SUM(${cnaeColumn})::bigint AS "count",
          MIN(m."lat") AS "lat", MIN(m."lng") AS "lng"
        FROM "cnpj_map_cnae_counts" m
        WHERE m."cnae" = ANY(${query.cnaes}::text[]) AND ${mapStatesWhere(query)} AND ${mapBBoxWhere(bbox)}
        GROUP BY m."cityCode"
        HAVING SUM(${cnaeColumn}) > 0
        ORDER BY 3 DESC
        LIMIT 4000
      ) x
      JOIN "cnpj_cities" ci ON ci."code" = x."cityCode"
      LEFT JOIN "cnpj_city_geo" geo ON geo."code" = x."cityCode"
      ORDER BY x."count" DESC`,
    );
  }
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  // Municipality markers always sit on the municipality centroid, so bounding by cnpj_city_geo avoids joining
  // cep_geo across millions of establishments before grouping.
  const bounded = bbox
    ? Prisma.sql`${where} AND e."cityCode" = ANY(ARRAY(
        SELECT g."code" FROM "cnpj_city_geo" g
        WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
          AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}))`
    : where;
  return aggregate(
    db,
    timeoutMs,
    (tx) => tx.$queryRaw<
      {
        state: string;
        cityCode: string;
        city: string;
        latitude: number | null;
        longitude: number | null;
        count: bigint;
      }[]
    >`
    SELECT x."state" AS state, x."cityCode" AS "cityCode", ci."name" AS city,
      geo."lat" AS latitude, geo."lng" AS longitude, x."count" AS count
    FROM (
      SELECT e."state", e."cityCode", COUNT(*)::bigint AS "count"
      FROM "cnpj_establishments" e
      ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
      WHERE ${bounded}
      GROUP BY e."state", e."cityCode"
      ORDER BY 3 DESC
      LIMIT 4000
    ) x
    JOIN "cnpj_cities" ci ON ci."code" = x."cityCode"
    LEFT JOIN "cnpj_city_geo" geo ON geo."code" = x."cityCode"
    ORDER BY x."count" DESC`,
  );
}

export async function mapCountByGrid(
  db: ReadDb,
  query: CnpjBaseQuery,
  bbox: BBox,
  cellDegrees: number,
  timeoutMs = DESCOBERTA_AGGREGATE_TIMEOUT_MS,
) {
  // Typed: an untyped parameter in "cell / 2" is read as an integer and a fractional cell fails.
  const cell = Prisma.sql`${cellDegrees}::float8`;
  const column = mapCountColumn(query);
  if (column && (await hasMapCounts(db))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
      SELECT
        (FLOOR(m."lat" / ${cell}) * ${cell} + ${cell} / 2) AS latitude,
        (FLOOR(m."lng" / ${cell}) * ${cell} + ${cell} / 2) AS longitude,
        SUM(${column})::bigint AS count
      FROM "cnpj_map_counts" m
      WHERE ${mapStatesWhere(query)} AND ${mapBBoxWhere(bbox)} AND ${column} > 0
      GROUP BY 1, 2
      ORDER BY count DESC
      LIMIT 4000`,
    );
  }
  const wideBox =
    bbox.north - bbox.south >= CNAE_GRID_MUNICIPALITY_MIN_SPAN_DEG ||
    bbox.east - bbox.west >= 2 * CNAE_GRID_MUNICIPALITY_MIN_SPAN_DEG;
  const cnaeColumn = mapCnaeCountColumn(query);
  if (wideBox && cnaeColumn && (await cnaeMapCountsReadyFor(db, query))) {
    return aggregate(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
      SELECT
        (FLOOR(m."lat" / ${cell}) * ${cell} + ${cell} / 2) AS latitude,
        (FLOOR(m."lng" / ${cell}) * ${cell} + ${cell} / 2) AS longitude,
        SUM(${cnaeColumn})::bigint AS count
      FROM "cnpj_map_cnae_counts" m
      WHERE m."cnae" = ANY(${query.cnaes}::text[]) AND ${mapStatesWhere(query)} AND ${mapBBoxWhere(bbox)} AND ${cnaeColumn} > 0
      GROUP BY 1, 2
      ORDER BY count DESC
      LIMIT 4000`,
    );
  }
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  if (!wideBox && query.cnaes.length > 0) {
    const URBAN_GRID_CEP_MAX = 2_000;
    // Narrow urban grid with CNAE: use the box's CEPs directly when small; in dense metro boxes
    // (> 2,000 CEPs, e.g. São Paulo capital), drive from the (cityCode, mainCnae) index so Postgres
    // reads only matching CNAE rows instead of probing 20,000+ CEPs across millions of establishments.
    const boxCeps = await db.$queryRaw<{ cep: string }[]>`
      SELECT g."cep" FROM "cep_geo" g
      WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
        AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}
      LIMIT ${URBAN_GRID_CEP_MAX + 1}`;
    if (boxCeps.length > 0 && boxCeps.length <= URBAN_GRID_CEP_MAX) {
      const cepList = boxCeps.map((row) => row.cep);
      return aggregate(
        db,
        timeoutMs,
        (tx) => tx.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
        SELECT
          (FLOOR(cep."lat" / ${cell}) * ${cell} + ${cell} / 2) AS latitude,
          (FLOOR(cep."lng" / ${cell}) * ${cell} + ${cell} / 2) AS longitude,
          COUNT(*)::bigint AS count
        FROM "cnpj_establishments" e
        JOIN "cep_geo" cep ON cep."cep" = e."postalCode"
        ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
        WHERE ${where} AND e."postalCode" = ANY(${cepList}::text[])
        GROUP BY 1, 2
        ORDER BY count DESC
        LIMIT 4000`,
      );
    }
    if (boxCeps.length > URBAN_GRID_CEP_MAX) {
      const cityCodes = await nearbyCityCodes(db, bbox);
      if (cityCodes.length > 0) {
        const matchedCte = joinCnaeBranches(query, (cnaeMode) => {
          const part = buildCnpjBaseWhere(query, { cnaeMode });
          return Prisma.sql`
            SELECT e."cnpj", e."postalCode"
            FROM "cnpj_establishments" e
            ${part.needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
            WHERE e."cityCode" = ANY(${cityCodes}::text[])
              AND e."postalCode" IS NOT NULL
              AND ${part.where}`;
        });
        return aggregate(
          db,
          timeoutMs,
          (tx) => tx.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
          WITH matched AS MATERIALIZED (
            ${matchedCte}
          )
          SELECT
            (FLOOR(cep."lat" / ${cell}) * ${cell} + ${cell} / 2) AS latitude,
            (FLOOR(cep."lng" / ${cell}) * ${cell} + ${cell} / 2) AS longitude,
            COUNT(*)::bigint AS count
          FROM matched m
          JOIN "cep_geo" cep ON cep."cep" = m."postalCode"
          WHERE cep."lat" BETWEEN ${bbox.south} AND ${bbox.north}
            AND cep."lng" BETWEEN ${bbox.west} AND ${bbox.east}
          GROUP BY 1, 2
          ORDER BY count DESC
          LIMIT 4000`,
        );
      }
    }
  }
  return aggregate(
    db,
    timeoutMs,
    (tx) => tx.$queryRaw<{ latitude: number; longitude: number; count: bigint }[]>`
    SELECT
      (FLOOR(${POINT_LAT} / ${cell}) * ${cell} + ${cell} / 2) AS latitude,
      (FLOOR(${POINT_LNG} / ${cell}) * ${cell} + ${cell} / 2) AS longitude,
      COUNT(*)::bigint AS count
    FROM "cnpj_establishments" e
    ${needsCompanyJoin ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"` : Prisma.empty}
    ${GEO_JOINS}
    WHERE ${where} AND ${bboxWhere(bbox)}
    GROUP BY 1, 2
    ORDER BY count DESC
    LIMIT 4000`,
  );
}

const URBAN_CITY_MARGIN_DEG = 0.45;

async function nearbyCityCodes(db: ReadDb, bbox: BBox): Promise<string[]> {
  const rows = await db.$queryRaw<{ code: string }[]>`
    SELECT g."code" FROM "cnpj_city_geo" g
    WHERE g."lat" BETWEEN ${bbox.south - URBAN_CITY_MARGIN_DEG} AND ${bbox.north + URBAN_CITY_MARGIN_DEG}
      AND g."lng" BETWEEN ${bbox.west - URBAN_CITY_MARGIN_DEG} AND ${bbox.east + URBAN_CITY_MARGIN_DEG}`;
  return rows.map((row) => row.code);
}

function joinCnaeBranches(
  query: CnpjBaseQuery,
  buildBranch: (mode: "main" | "secondary") => Prisma.Sql,
): Prisma.Sql {
  const modes: Array<"main" | "secondary"> = query.anyCnae ? ["main", "secondary"] : ["main"];
  const branches = modes.map(buildBranch);
  return branches.length === 1 ? branches[0]! : Prisma.join(branches, "\n        UNION\n        ");
}

function sliceMapAllPage(rows: DescobertaRow[]) {
  const more = rows.length > MAP_ALL_MAX;
  const page = more ? rows.slice(0, MAP_ALL_MAX) : rows;
  return { items: page.map(companyToDto), truncated: more };
}

/** The most pins one map view gets; past it the view says so and the clusters show the rest. */
export const MAP_POINTS_MAX = 500;
/** A box at most this tall (and twice as wide), about zoom 15 and closer, gets every company in it. */
export const MAP_ALL_SPAN_DEG = 0.04;
/**
 * Cap for a zoomed-in box. A street block holds far fewer, but a virtual-office building (Av. Paulista) holds tens
 * of thousands at one address; those stack into one count pin anyway.
 */
export const MAP_ALL_MAX = 2_000;

/**
 * Pins in a box, at most {@link MAP_POINTS_MAX}, picked by CEP so they spread over the box instead of piling up in
 * one corner: the box's CEPs (from the precomputed counts, or the CEP centroids with an activity filter) each give a
 * few establishments through the CEP index. Only establishments placed by their own CEP are pinned; the ones known
 * only by municipality stay in the clusters, rather than stacking on the city centre.
 */
export async function mapPoints(db: ReadDb, query: CnpjBaseQuery, bbox: BBox, timeoutMs = 8_000) {
  const limit = Math.max(1, Math.min(query.limit, MAP_POINTS_MAX));
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const companyJoin = needsCompanyJoin
    ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"`
    : Prisma.empty;
  const hydrate = (keys: Prisma.Sql) =>
    withTimeout(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<DescobertaRow[]>`
      WITH page AS MATERIALIZED (${keys})
      SELECT ${RESULT_COLUMNS}
      ${HYDRATE_JOINS}`,
      "64MB",
      true,
    );
  let rows: DescobertaRow[];
  let truncated: boolean | null = null;
  if (
    bbox.north - bbox.south <= MAP_ALL_SPAN_DEG &&
    bbox.east - bbox.west <= 2 * MAP_ALL_SPAN_DEG
  ) {
    // Zoomed in: every company in the box, not a sample. Those with a street-number coordinate are found by it;
    // the rest by their CEP centroid, unless their own coordinate puts them elsewhere.
    const boxCeps = await db.$queryRaw<{ cep: string }[]>`
      SELECT g."cep" FROM "cep_geo" g
      WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
        AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}
      LIMIT 20000`;
    const cepList = boxCeps.map((row) => row.cep);
    if (query.cnaes.length > 0) {
      // Zoomed-in CNAE view (e.g. Av. Paulista z15-16 + restaurants): intersect the covering (cityCode, CNAE)
      // index-only set with the covering cnpj_geocodes (lat, lng) set via hash join, plus non-geocoded box CEPs,
      // then PK-hydrate only the matched CNPJs so dense virtual-office boxes never scan 60k+ unrelated rows.
      const cityCodes = await nearbyCityCodes(db, bbox);
      if (cityCodes.length > 0) {
        const cnaeBaseSql = joinCnaeBranches(query, (cnaeMode) =>
          cnaeMode === "main"
            ? Prisma.sql`
                SELECT e."cnpj", e."postalCode"
                FROM "cnpj_establishments" e
                WHERE e."cityCode" = ANY(${cityCodes}::text[])
                  AND e."mainCnae" = ANY(${query.cnaes}::text[])`
            : Prisma.sql`
                SELECT e."cnpj", e."postalCode"
                FROM "cnpj_establishments" e
                WHERE e."cityCode" = ANY(${cityCodes}::text[])
                  AND e."secondaryCnaes" && ${query.cnaes}::text[]`,
        );
        const cepFallbackBranch =
          cepList.length > 0
            ? Prisma.sql`
                UNION ALL
                SELECT cb."cnpj"
                FROM cnae_base cb
                WHERE cb."postalCode" = ANY(${cepList}::text[])
                  AND NOT EXISTS (SELECT 1 FROM "cnpj_geocodes" g2 WHERE g2."cnpj" = cb."cnpj")`
            : Prisma.empty;
        const keyRows = await withTimeout(
          db,
          timeoutMs,
          (tx) => tx.$queryRaw<{ cnpj: string }[]>`
          WITH cnae_base AS MATERIALIZED (
            ${cnaeBaseSql}
          ),
          box_geo AS MATERIALIZED (
            SELECT g."cnpj"
            FROM "cnpj_geocodes" g
            WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
              AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}
          ),
          in_box AS (
            SELECT cb."cnpj"
            FROM cnae_base cb
            JOIN box_geo bg ON bg."cnpj" = cb."cnpj"
            ${cepFallbackBranch}
          )
          SELECT e."cnpj"
          FROM (SELECT DISTINCT "cnpj" FROM in_box) k
          JOIN "cnpj_establishments" e ON e."cnpj" = k."cnpj"
          ${companyJoin}
          WHERE ${where}
          LIMIT ${MAP_ALL_MAX + 1}`,
          "64MB",
          false,
        );
        if (keyRows.length === 0) return { items: [], truncated: false };
        const more = keyRows.length > MAP_ALL_MAX;
        const pageKeys = (more ? keyRows.slice(0, MAP_ALL_MAX) : keyRows).map((row) => row.cnpj);
        rows = await hydrate(Prisma.sql`SELECT unnest(${pageKeys}::text[]) AS "cnpj"`);
        return { items: rows.map(companyToDto), truncated: more };
      }
    }
    rows = await hydrate(Prisma.sql`
      SELECT k."cnpj" FROM (
        (SELECT e."cnpj"
        FROM "cnpj_establishments" e
        ${companyJoin}
        -- The box's geocoded CNPJs as a list: the establishments are then read by primary key, never scanned.
        WHERE e."cnpj" = ANY(ARRAY(
            SELECT g."cnpj" FROM "cnpj_geocodes" g
            WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
              AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}))
          AND ${where}
        LIMIT ${MAP_ALL_MAX + 1})
        UNION ALL
        SELECT e."cnpj"
        FROM "cnpj_establishments" e
        ${companyJoin}
        WHERE e."postalCode" = ANY(${cepList}::text[])
          AND NOT EXISTS (SELECT 1 FROM "cnpj_geocodes" g2 WHERE g2."cnpj" = e."cnpj")
          AND ${where}
      ) k
      LIMIT ${MAP_ALL_MAX + 1}`);
    return sliceMapAllPage(rows);
  }
  if (query.cnaes.length === 0 && (await hasMapCounts(db))) {
    const base = mapBaseColumn(query);
    const exact = mapCountColumn(query);
    const boxed = Prisma.sql`${mapStatesWhere(query)} AND ${mapBBoxWhere(bbox)} AND m."cep" <> '' AND ${base} > 0`;
    const sizes = await withTimeout(
      db,
      timeoutMs,
      (tx) => tx.$queryRaw<{ ceps: bigint; total: bigint | null; exact: bigint | null }[]>`
      SELECT COUNT(DISTINCT m."cep")::bigint AS ceps, SUM(${base})::bigint AS total,
        ${exact ? Prisma.sql`SUM(${exact})::bigint` : Prisma.sql`NULL::bigint`} AS exact
      FROM "cnpj_map_counts" m
      WHERE ${boxed}`,
    );
    const ceps = Number(sizes[0]?.ceps ?? 0);
    const total = Number(sizes[0]?.total ?? 0);
    if (ceps === 0) return { items: [], truncated: false };
    if (exact) truncated = Number(sizes[0]?.exact ?? 0) > limit;
    // Few enough to show them all: every CEP gives all it has. Otherwise a few per CEP, CEPs in a scattered order.
    const perCep =
      total <= limit
        ? limit + 1
        : Math.max(exact ? 1 : 2, Math.ceil(((limit + 1) * (exact ? 1 : 2)) / ceps));
    rows = await hydrate(Prisma.sql`
      SELECT x."cnpj"
      FROM (
        SELECT m."cep" FROM "cnpj_map_counts" m
        WHERE ${boxed}
        GROUP BY m."cep"
        ORDER BY md5(m."cep")
      ) box
      CROSS JOIN LATERAL (
        SELECT e."cnpj"
        FROM "cnpj_establishments" e
        ${companyJoin}
        WHERE e."postalCode" = box."cep" AND ${where}
        LIMIT ${perCep}
      ) x
      LIMIT ${limit + 1}`);
  } else {
    // The box's CEPs go in as a list, so the planner sees how many rows they hold and can meet the activity
    // indexes in one bitmap.
    const boxCeps = await db.$queryRaw<{ cep: string }[]>`
      SELECT g."cep" FROM "cep_geo" g
      WHERE g."lat" BETWEEN ${bbox.south} AND ${bbox.north}
        AND g."lng" BETWEEN ${bbox.west} AND ${bbox.east}
      LIMIT 20000`;
    if (boxCeps.length === 0) return { items: [], truncated: false };
    const cepList = boxCeps.map((row) => row.cep);
    rows = await hydrate(Prisma.sql`
      SELECT e."cnpj"
      FROM "cnpj_establishments" e
      ${companyJoin}
      WHERE ${where} AND e."postalCode" = ANY(${cepList}::text[])
      LIMIT ${limit + 1}`);
  }
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  return { items: page.map(companyToDto), truncated: truncated ?? more };
}

export async function radarCompanies(
  db: ReadDb,
  query: CnpjBaseQuery,
  origin: { latitude: number; longitude: number; radiusKm: number },
  timeoutMs = 15_000,
): Promise<{
  count: number;
  countIsExact: boolean;
  nearest: Array<DescobertaCompany & { distanceKm: number }>;
}> {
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
  // Bounded like the count: a wide radius over the whole base must not hold a connection for minutes.
  const nearest = await withTimeout(
    db,
    timeoutMs + 5_000,
    (tx) => tx.$queryRaw<(DescobertaRow & { distanceKm: number })[]>`
    WITH page AS MATERIALIZED (
      SELECT e."cnpj", ${distance} AS "distanceKm"
      ${KEY_JOINS(needsCompanyJoin)}
      WHERE ${where}
      ORDER BY "distanceKm" ASC, e."cnpj"
      LIMIT ${query.limit}
    )
    SELECT ${RESULT_COLUMNS}, p."distanceKm"
    ${HYDRATE_JOINS}
    ORDER BY p."distanceKm" ASC, p."cnpj"`,
  );
  let count = nearest.length;
  let countIsExact = nearest.length < query.limit;
  if (!countIsExact) {
    try {
      const rows = await withTimeout(
        db,
        timeoutMs,
        (tx) => tx.$queryRaw<{ total: bigint }[]>`
        SELECT COUNT(*)::bigint AS total
        ${KEY_JOINS(needsCompanyJoin)}
        WHERE ${where}`,
      );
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
  const currentPrecision: GeoPrecision =
    cepGeoRows > 0 ? "cep" : cityGeoRows > 0 ? "municipality" : "none";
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
    const rows = await withTimeout(
      db,
      45_000,
      (tx) => tx.$queryRaw<
        {
          withCep: bigint;
          missingCep: bigint;
          distinctCep: bigint;
          withCityGeo: bigint;
          withCepCentroid: bigint;
          placeable: bigint;
        }[]
      >`
      SELECT
        COUNT(*) FILTER (WHERE e."postalCode" IS NOT NULL AND length(e."postalCode") = 8) AS "withCep",
        COUNT(*) FILTER (WHERE e."postalCode" IS NULL OR e."postalCode" = '') AS "missingCep",
        COUNT(DISTINCT e."postalCode") FILTER (WHERE length(e."postalCode") = 8) AS "distinctCep",
        COUNT(*) FILTER (WHERE geo."code" IS NOT NULL) AS "withCityGeo",
        COUNT(*) FILTER (WHERE cep."cep" IS NOT NULL) AS "withCepCentroid",
        COUNT(*) FILTER (WHERE cep."lat" IS NOT NULL OR geo."lat" IS NOT NULL) AS placeable
      FROM "cnpj_establishments" e
      LEFT JOIN "cnpj_city_geo" geo ON geo."code" = e."cityCode"
      LEFT JOIN "cep_geo" cep ON cep."cep" = e."postalCode"`,
    );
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
    db.$queryRaw<
      {
        dataset: string;
        period: string;
        rows: number;
        finishedAt: Date | null;
        notes: string | null;
      }[]
    >`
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
      notes:
        last.states.includes("*") || last.states.length === 0
          ? "all Brazil"
          : last.states.join(","),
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
      WHERE lower("description") LIKE ${pattern} OR "code" LIKE ${`${query!.replace(/\D/g, "")}%`}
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
      WHERE lower("description") LIKE ${pattern} OR "code" LIKE ${`${query!.replace(/\D/g, "")}%`}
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
  rows: {
    cep: string;
    lat: number;
    lng: number;
    city: string | null;
    state: string | null;
    source: string;
  }[],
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

function kmBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Distance in km from a point to a `[lng, lat]` polyline, on a local equirectangular projection. */
export function distanceToPathKm(
  lat: number,
  lng: number,
  path: readonly [number, number][],
): number {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.57;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < path.length - 1; i += 1) {
    const [aLng, aLat] = path[i]!;
    const [bLng, bLat] = path[i + 1]!;
    const ax = (aLng - lng) * kx;
    const ay = (aLat - lat) * ky;
    const bx = (bLng - lng) * kx;
    const by = (bLat - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    best = Math.min(best, Math.sqrt(px * px + py * py));
  }
  return path.length === 1 ? kmBetween(lat, lng, path[0]![1], path[0]![0]) : best;
}

/** Points along a `[lng, lat]` path no more than `spacingKm` apart, at most `maxVertices`. */
export function densifyPath(
  path: readonly [number, number][],
  spacingKm: number,
  maxVertices = 600,
): { vertices: [number, number][]; spacingKm: number } {
  let total = 0;
  for (let i = 0; i < path.length - 1; i += 1) {
    total += kmBetween(path[i]![1], path[i]![0], path[i + 1]![1], path[i + 1]![0]);
  }
  const spacing = Math.max(spacingKm, total / Math.max(1, maxVertices - path.length));
  const vertices: [number, number][] = [];
  for (let i = 0; i < path.length - 1; i += 1) {
    const [aLng, aLat] = path[i]!;
    const [bLng, bLat] = path[i + 1]!;
    const steps = Math.max(1, Math.ceil(kmBetween(aLat, aLng, bLat, bLng) / spacing));
    for (let s = 0; s < steps; s += 1) {
      vertices.push([aLng + ((bLng - aLng) * s) / steps, aLat + ((bLat - aLat) * s) / steps]);
    }
  }
  vertices.push(path[path.length - 1]!);
  return { vertices, spacingKm: spacing };
}

/**
 * Companies within `corridorKm` of a driving route, nearest first. Rows are narrowed by one padded box per
 * stretch of the route, ranked by distance to the nearest densified vertex, then measured exactly.
 */
export async function corridorCompanies(
  db: ReadDb,
  query: CnpjBaseQuery,
  path: readonly [number, number][],
  corridorKm: number,
  timeoutMs = 20_000,
): Promise<{
  items: Array<DescobertaCompany & { distanceToRouteKm: number }>;
  truncated: boolean;
}> {
  if (path.length < 2) return { items: [], truncated: false };
  const { vertices, spacingKm } = densifyPath(path, corridorKm / 2);
  const reach = Math.sqrt(corridorKm ** 2 + (spacingKm / 2) ** 2);
  const boxes: Prisma.Sql[] = [];
  const chunk = 25;
  for (let i = 0; i < vertices.length; i += chunk - 1) {
    const part = vertices.slice(i, i + chunk);
    if (part.length === 0) continue;
    const lats = part.map(([, lat]) => lat);
    const lngs = part.map(([lng]) => lng);
    const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const padLat = reach / 110.57;
    const padLng = reach / (111.32 * Math.max(0.05, Math.cos((midLat * Math.PI) / 180)));
    boxes.push(Prisma.sql`(${POINT_LAT} BETWEEN ${Math.min(...lats) - padLat} AND ${Math.max(...lats) + padLat}
      AND ${POINT_LNG} BETWEEN ${Math.min(...lngs) - padLng} AND ${Math.max(...lngs) + padLng})`);
  }
  const values = Prisma.join(
    vertices.map(([lng, lat]) => Prisma.sql`(${lat}::float8, ${lng}::float8)`),
  );
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const allLats = vertices.map(([, lat]) => lat);
  const allLngs = vertices.map(([lng]) => lng);
  const padLat = reach / 110.57;
  const padLng = reach / (111.32 * Math.max(0.05, Math.cos((allLats[0]! * Math.PI) / 180)));
  const pathCities = geoCityPrefilter({
    south: Math.min(...allLats) - padLat,
    north: Math.max(...allLats) + padLat,
    west: Math.min(...allLngs) - padLng,
    east: Math.max(...allLngs) + padLng,
  });
  const fetch = query.limit + 1;
  // Bounded: a corridor through a dense city with no filters can touch millions of rows.
  const rows = await withTimeout(
    db,
    timeoutMs,
    (tx) => tx.$queryRaw<(DescobertaRow & { approxKm: number })[]>`
    WITH page AS MATERIALIZED (
      SELECT s."cnpj", s."approxKm" FROM (
        SELECT e."cnpj",
          sqrt((SELECT MIN(
            power(110.57 * (v.lat - ${POINT_LAT}), 2) +
            power(111.32 * cos(radians(v.lat)) * (v.lng - ${POINT_LNG}), 2)
          ) FROM (VALUES ${values}) AS v(lat, lng))) AS "approxKm"
        ${KEY_JOINS(needsCompanyJoin)}
        WHERE ${where} AND ${pathCities} AND ${POINT_LAT} IS NOT NULL AND (${Prisma.join(boxes, " OR ")})
      ) s
      WHERE s."approxKm" <= ${reach}
      ORDER BY s."approxKm" ASC, s."cnpj"
      LIMIT ${fetch}
    )
    SELECT ${RESULT_COLUMNS}, p."approxKm"
    ${HYDRATE_JOINS}
    ORDER BY p."approxKm" ASC, p."cnpj"`,
  );
  const measured = rows
    .filter((row) => row.latitude !== null && row.longitude !== null)
    .map((row) => ({
      row,
      distance: distanceToPathKm(Number(row.latitude), Number(row.longitude), path),
    }))
    .filter((entry) => entry.distance <= corridorKm)
    .sort((a, b) => a.distance - b.distance);
  return {
    items: measured.slice(0, query.limit).map(({ row, distance }) => ({
      ...companyToDto(row),
      distanceToRouteKm: Math.round(distance * 1000) / 1000,
    })),
    truncated: rows.length > query.limit,
  };
}

/** The start of the current America/Sao_Paulo calendar month (UTC-3, no daylight time) and the next one. */
export function saoPauloMonthWindow(now = new Date()): { start: Date; next: Date } {
  const local = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1, 3, 0, 0)),
    next: new Date(Date.UTC(year, month + 1, 1, 3, 0, 0)),
  };
}

/**
 * How many companies the workspace added from Descoberta since `since`: every Descoberta addition goes to Minhas
 * Contas through a candidate with source "descoberta", so the candidates created in the month are the quota used.
 */
export async function countDescobertaListAdds(
  prisma: Pick<PrismaClient, "discoveryCandidate">,
  spaceId: string,
  since: Date,
): Promise<number> {
  return prisma.discoveryCandidate.count({
    where: { spaceId, source: "descoberta", createdAt: { gte: since } },
  });
}

/** Companies a name search looks through at most: a very common name narrows by the other filters within these. */
const PEOPLE_NAME_ROOTS = 1000;

/**
 * "Maria  Silva" → "maria & silva:*": every word, accents folded, the last one as a prefix so a name being typed
 * already finds the person. Null when no word is left.
 */
export function partnerNameTsQuery(name: string | undefined): string | null {
  const words = (name ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0)
    .slice(0, 8);
  if (words.length === 0) return null;
  return words.map((word, index) => (index === words.length - 1 ? `${word}:*` : word)).join(" & ");
}

export type DescobertaPartnerRow = {
  id: bigint;
  root: string;
  kind: string;
  name: string;
  qualification: string | null;
  qualificationText: string | null;
  ageBand: string | null;
  enteredAt: string | null;
  document: string | null;
};

/**
 * Lista de Pessoas: the Receita partners of the head offices the company filters keep, a page of companies at a time
 * (the company search's own cursor), each with every partner that fits the qualification and age band asked for.
 */
export async function descobertaPeople(
  db: ReadDb,
  query: CnpjBaseQuery,
  options: {
    qualifications?: string[] | undefined;
    ageBands?: string[] | undefined;
    name?: string | undefined;
  },
  cursor?: { openedAt: string | null; cnpj: string },
): Promise<{
  companies: DescobertaCompany[];
  partners: DescobertaPartnerRow[];
  nextCursor: string | null;
}> {
  const qualifications = options.qualifications?.filter(Boolean) ?? [];
  const ageBands = options.ageBands?.filter(Boolean) ?? [];
  const nameQuery = partnerNameTsQuery(options.name);
  let nameRoots: string[] | undefined;
  if (nameQuery) {
    // The people with that name first (full-text index on the folded name), then their companies through the filters.
    const rows = await withTimeout(
      db,
      DESCOBERTA_SEARCH_TIMEOUT_MS,
      (tx) => tx.$queryRaw<{ root: string }[]>`
        SELECT DISTINCT p."root" FROM "cnpj_partners" p
        WHERE to_tsvector('simple', p."nameKey") @@ to_tsquery('simple', ${nameQuery})
        LIMIT ${PEOPLE_NAME_ROOTS}`,
    );
    nameRoots = rows.map((row) => row.root);
    if (nameRoots.length === 0) return { companies: [], partners: [], nextCursor: null };
  }
  const page = await searchDescoberta(
    db,
    {
      ...query,
      ...(nameRoots ? { cnpjs: nameRoots } : {}),
      headOffice: true,
      hasPartners: true,
      ...(qualifications.length > 0 ? { partnerQualifications: qualifications } : {}),
      ...(ageBands.length > 0 ? { partnerAgeBands: ageBands } : {}),
    },
    cursor,
  );
  const roots = [...new Set(page.items.map((item) => item.root))];
  if (roots.length === 0) return { companies: [], partners: [], nextCursor: page.nextCursor };
  const filters: Prisma.Sql[] = [Prisma.sql`p."root" = ANY(${roots}::text[])`];
  if (qualifications.length > 0) {
    filters.push(Prisma.sql`p."qualification" = ANY(${qualifications}::text[])`);
  }
  if (ageBands.length > 0) filters.push(Prisma.sql`p."ageBand" = ANY(${ageBands}::text[])`);
  if (nameQuery) {
    filters.push(
      Prisma.sql`to_tsvector('simple', p."nameKey") @@ to_tsquery('simple', ${nameQuery})`,
    );
  }
  const partners = await withTimeout(
    db,
    DESCOBERTA_SEARCH_TIMEOUT_MS,
    (tx) => tx.$queryRaw<DescobertaPartnerRow[]>`
    SELECT p."id", p."root", p."kind", p."name", p."qualification", q."description" AS "qualificationText",
      p."ageBand", p."enteredAt", p."document"
    FROM "cnpj_partners" p
    LEFT JOIN "cnpj_partner_qualifications" q ON q."code" = p."qualification"
    WHERE ${Prisma.join(filters, " AND ")}
    ORDER BY p."root", p."name"
    LIMIT 2000`,
  );
  return { companies: page.items, partners, nextCursor: page.nextCursor };
}

/** The Receita partners of a company (its CNPJ root), for the people of a new account. */
export async function receitaPartnersOf(
  db: ReadDb,
  root: string,
): Promise<Array<{ name: string; qualificationText: string | null; kind: string }>> {
  return db.$queryRaw`
    SELECT p."name", q."description" AS "qualificationText", p."kind"
    FROM "cnpj_partners" p
    LEFT JOIN "cnpj_partner_qualifications" q ON q."code" = p."qualification"
    WHERE p."root" = ${root}
    ORDER BY p."name"
    LIMIT 200`;
}

/** The Receita phone of an establishment, or of its company's head office when the CNPJ is a root or has none. */
export async function receitaPhoneOf(db: ReadDb, cnpj: string): Promise<string | null> {
  const digits = cnpj.replace(/\D/g, "");
  const root = digits.slice(0, 8);
  if (root.length !== 8) return null;
  const rows = await db.$queryRaw<{ phone: string | null }[]>`
    SELECT "phone" FROM "cnpj_establishments"
    WHERE "root" = ${root} AND "phone" IS NOT NULL
    ORDER BY ("cnpj" = ${digits}) DESC, "headOffice" DESC
    LIMIT 1`;
  return rows[0]?.phone ?? null;
}
