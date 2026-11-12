import { Prisma, type PrismaClient } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "$executeRaw" | "$queryRaw">;

/** An active establishment as the import writes it. */
export type CnpjEstablishmentRow = {
  cnpj: string;
  root: string;
  headOffice: boolean;
  tradeName: string | null;
  openedAt: string | null;
  mainCnae: string;
  secondaryCnaes: string[];
  state: string;
  cityCode: string;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  districtKey: string | null;
  postalCode: string | null;
  phone: string | null;
};

export type CnpjCompanyRow = {
  root: string;
  legalName: string;
  size: string | null;
  capital: number | null;
};

const column = <T, K extends keyof T>(rows: T[], key: K) => rows.map((row) => row[key]);

/** Writes a batch of establishments, replacing what an earlier import wrote for the same CNPJ. */
export async function upsertCnpjEstablishments(db: Db, rows: CnpjEstablishmentRow[]) {
  if (rows.length === 0) return 0;
  // A row's secondary CNAEs travel as one comma-separated text, since arrays of arrays cannot be unnested.
  const secondary = rows.map((row) => row.secondaryCnaes.join(","));
  return db.$executeRaw`
    INSERT INTO "cnpj_establishments" (
      "cnpj", "root", "headOffice", "tradeName", "openedAt", "mainCnae", "secondaryCnaes", "state", "cityCode",
      "street", "number", "complement", "district", "districtKey", "postalCode", "phone", "updatedAt"
    )
    SELECT t."cnpj", t."root", t."headOffice", t."tradeName", t."openedAt", t."mainCnae",
      CASE WHEN t."secondary" = '' THEN ARRAY[]::TEXT[] ELSE string_to_array(t."secondary", ',') END,
      t."state", t."cityCode", t."street", t."number", t."complement", t."district", t."districtKey",
      t."postalCode", t."phone", now()
    FROM unnest(
      ${column(rows, "cnpj")}::text[], ${column(rows, "root")}::text[], ${column(rows, "headOffice")}::bool[],
      ${column(rows, "tradeName")}::text[], ${column(rows, "openedAt")}::text[], ${column(rows, "mainCnae")}::text[],
      ${secondary}::text[], ${column(rows, "state")}::text[], ${column(rows, "cityCode")}::text[],
      ${column(rows, "street")}::text[], ${column(rows, "number")}::text[], ${column(rows, "complement")}::text[],
      ${column(rows, "district")}::text[], ${column(rows, "districtKey")}::text[],
      ${column(rows, "postalCode")}::text[], ${column(rows, "phone")}::text[]
    ) AS t("cnpj", "root", "headOffice", "tradeName", "openedAt", "mainCnae", "secondary", "state", "cityCode",
      "street", "number", "complement", "district", "districtKey", "postalCode", "phone")
    ON CONFLICT ("cnpj") DO UPDATE SET
      "headOffice" = EXCLUDED."headOffice", "tradeName" = EXCLUDED."tradeName", "openedAt" = EXCLUDED."openedAt",
      "mainCnae" = EXCLUDED."mainCnae", "secondaryCnaes" = EXCLUDED."secondaryCnaes", "state" = EXCLUDED."state",
      "cityCode" = EXCLUDED."cityCode", "street" = EXCLUDED."street", "number" = EXCLUDED."number",
      "complement" = EXCLUDED."complement", "district" = EXCLUDED."district", "districtKey" = EXCLUDED."districtKey",
      "postalCode" = EXCLUDED."postalCode", "phone" = EXCLUDED."phone", "updatedAt" = now()`;
}

/** Writes a batch of companies, only those with an establishment imported, so a state-limited import stays small. */
export async function upsertCnpjCompanies(db: Db, rows: CnpjCompanyRow[]) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_companies" ("root", "legalName", "size", "capital", "updatedAt")
    SELECT t."root", t."legalName", t."size", t."capital", now()
    FROM unnest(
      ${column(rows, "root")}::text[], ${column(rows, "legalName")}::text[], ${column(rows, "size")}::text[],
      ${column(rows, "capital")}::float8[]
    ) AS t("root", "legalName", "size", "capital")
    WHERE EXISTS (SELECT 1 FROM "cnpj_establishments" e WHERE e."root" = t."root")
    ON CONFLICT ("root") DO UPDATE SET
      "legalName" = EXCLUDED."legalName", "size" = EXCLUDED."size", "capital" = EXCLUDED."capital",
      "updatedAt" = now()`;
}

/** Marks which companies opted for Simples Nacional and which are MEIs. */
export async function updateCnpjSimples(
  db: Db,
  rows: { root: string; simples: boolean; mei: boolean }[],
) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    UPDATE "cnpj_companies" c SET "simples" = t."simples", "mei" = t."mei"
    FROM unnest(
      ${column(rows, "root")}::text[], ${column(rows, "simples")}::bool[], ${column(rows, "mei")}::bool[]
    ) AS t("root", "simples", "mei")
    WHERE c."root" = t."root"`;
}

export async function upsertCnpjCities(
  db: Db,
  rows: { code: string; name: string; nameKey: string }[],
) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_cities" ("code", "name", "nameKey")
    SELECT * FROM unnest(
      ${column(rows, "code")}::text[], ${column(rows, "name")}::text[], ${column(rows, "nameKey")}::text[]
    )
    ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name", "nameKey" = EXCLUDED."nameKey"`;
}

export async function startCnpjImport(db: Db, month: string, states: string[]): Promise<string> {
  const id = `cnpj_${Date.now().toString(36)}`;
  await db.$executeRaw`
    INSERT INTO "cnpj_base_imports" ("id", "month", "states") VALUES (${id}, ${month}, ${states}::text[])`;
  return id;
}

export async function finishCnpjImport(db: Db, id: string, rows: number) {
  await db.$executeRaw`
    UPDATE "cnpj_base_imports" SET "finishedAt" = now(), "rows" = ${rows} WHERE "id" = ${id}`;
}

/** The states the base holds, from finished imports; "*" when one covered all of Brazil. */
export async function cnpjBaseStates(db: Db): Promise<string[]> {
  const rows = await db.$queryRaw<{ states: string[] }[]>`
    SELECT "states" FROM "cnpj_base_imports" WHERE "finishedAt" IS NOT NULL`;
  return [...new Set(rows.flatMap((row) => (row.states.length === 0 ? ["*"] : row.states)))];
}

/**
 * Whether the base holds this CNPJ as an active establishment. Nothing is said (`undefined`) when the base is not imported,
 * or holds only some states and the CNPJ is in none of them: a company is not refused for what the base does not cover.
 */
export async function cnpjInBase(db: Db, cnpj: string): Promise<boolean | undefined> {
  const states = await cnpjBaseStates(db);
  if (states.length === 0) return undefined;
  const rows = await db.$queryRaw<{ one: number }[]>`
    SELECT 1 AS one FROM "cnpj_establishments" WHERE "cnpj" = ${cnpj} LIMIT 1`;
  if (rows.length > 0) return true;
  return states.includes("*") ? false : undefined;
}

/** The registry's size codes of the sizes the product names; an MEI is told by its own flag. */
const SIZE_CODES: Record<string, string[]> = {
  me: ["01"],
  epp: ["03"],
  demais: ["05"],
  ME: ["01"],
  EPP: ["03"],
  DEMAIS: ["05"],
};

/** What a search of the base asks: every filter of a Discovery round that the base can answer. */
export type CnpjBaseQuery = {
  /** Seven-digit CNAE subclasses; a company matches by its main one, or a secondary one when `anyCnae`. None: any. */
  cnaes: string[];
  anyCnae: boolean;
  state?: string | undefined;
  /** Folded city names (lower case, no accents) to look in, and to leave out. */
  cityKeys: string[];
  /** Cities named with their state ("São Paulo - SP"), folded: one of the same name in another state is not it. */
  cityPlaces?: { key: string; state: string }[] | undefined;
  excludeCityKeys: string[];
  districtKeys: string[];
  excludeDistrictKeys: string[];
  /** Sizes as the product names them: an MEI, or a micro (ME), small (EPP) or other company that is not an MEI. */
  sizes: ("mei" | "me" | "epp" | "demais")[];
  mei?: boolean | undefined;
  simples?: boolean | undefined;
  headOffice?: boolean | undefined;
  openedFrom?: string | undefined;
  openedTo?: string | undefined;
  /** Only branches in another state than their company's head office: a company reaching a new state. */
  otherStateThanHeadOffice?: boolean | undefined;
  /** CNPJ roots the workspace already has, as candidates, accounts or exclusions. */
  knownRoots: string[];
  limit: number;
};

export type CnpjBaseResult = CnpjEstablishmentRow & {
  cityName: string;
  legalName: string | null;
  size: string | null;
  capital: number | null;
  simples: boolean | null;
  mei: boolean | null;
};

/**
 * The active establishments that fit every filter, none of a company the workspace already has, newest first. Every
 * fact asked for is in the registry's own data, so each company shown matches what was asked.
 */
export async function searchCnpjBase(db: Db, query: CnpjBaseQuery): Promise<CnpjBaseResult[]> {
  const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (query.cnaes.length > 0) {
    where.push(
      query.anyCnae
        ? Prisma.sql`(e."mainCnae" = ANY(${query.cnaes}::text[]) OR e."secondaryCnaes" && ${query.cnaes}::text[])`
        : Prisma.sql`e."mainCnae" = ANY(${query.cnaes}::text[])`,
    );
  }
  if (query.otherStateThanHeadOffice) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_establishments" h
      WHERE h."root" = e."root" AND h."headOffice" AND h."state" <> e."state"
    )`);
  }
  if (query.state) where.push(Prisma.sql`e."state" = ${query.state}`);
  const places = query.cityPlaces ?? [];
  if (query.cityKeys.length > 0 || places.length > 0) {
    where.push(
      Prisma.sql`(${Prisma.join(
        [
          ...(query.cityKeys.length > 0
            ? [Prisma.sql`ci."nameKey" = ANY(${query.cityKeys}::text[])`]
            : []),
          ...places.map(
            (place) => Prisma.sql`(ci."nameKey" = ${place.key} AND e."state" = ${place.state})`,
          ),
        ],
        " OR ",
      )})`,
    );
  }
  if (query.excludeCityKeys.length > 0) {
    where.push(Prisma.sql`NOT (ci."nameKey" = ANY(${query.excludeCityKeys}::text[]))`);
  }
  if (query.districtKeys.length > 0) {
    where.push(Prisma.sql`e."districtKey" = ANY(${query.districtKeys}::text[])`);
  }
  if (query.excludeDistrictKeys.length > 0) {
    where.push(
      Prisma.sql`(e."districtKey" IS NULL OR NOT (e."districtKey" = ANY(${query.excludeDistrictKeys}::text[])))`,
    );
  }
  if (query.sizes.length > 0) {
    // The registry gives an MEI the micro size too, so a micro company that is not an MEI is told apart by the flag.
    const codes = query.sizes.flatMap(
      (size) => SIZE_CODES[size.toLowerCase()] ?? SIZE_CODES[size] ?? [],
    );
    const bySize = Prisma.sql`(c."size" = ANY(${codes}::text[]) AND c."mei" IS NOT TRUE)`;
    where.push(query.sizes.includes("mei") ? Prisma.sql`(${bySize} OR c."mei" = true)` : bySize);
  }
  if (query.mei !== undefined) where.push(Prisma.sql`c."mei" IS NOT DISTINCT FROM ${query.mei}`);
  if (query.simples !== undefined) {
    where.push(Prisma.sql`c."simples" IS NOT DISTINCT FROM ${query.simples}`);
  }
  if (query.headOffice !== undefined) where.push(Prisma.sql`e."headOffice" = ${query.headOffice}`);
  if (query.openedFrom) where.push(Prisma.sql`e."openedAt" >= ${query.openedFrom}`);
  if (query.openedTo) where.push(Prisma.sql`e."openedAt" <= ${query.openedTo}`);
  if (query.knownRoots.length > 0) {
    where.push(Prisma.sql`NOT (e."root" = ANY(${query.knownRoots}::text[]))`);
  }
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae", e."secondaryCnaes",
      e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
      e."postalCode", e."phone", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"
    LIMIT ${query.limit}`;
}

/** The CNPJ roots a workspace already has: its candidates, its exclusions and its accounts. */
export async function knownCnpjRoots(
  prisma: Pick<PrismaClient, "discoveryCandidate" | "discoveryExclusion" | "targetAccount">,
  spaceId: string,
): Promise<string[]> {
  const [candidates, exclusions, accounts] = await Promise.all([
    prisma.discoveryCandidate.findMany({
      where: { spaceId, cnpjRoot: { not: null } },
      select: { cnpjRoot: true },
    }),
    prisma.discoveryExclusion.findMany({
      where: { spaceId, cnpjRoot: { not: null } },
      select: { cnpjRoot: true },
    }),
    prisma.targetAccount.findMany({
      where: { spaceId, legalIdentifier: { not: null } },
      select: { legalIdentifier: true },
    }),
  ]);
  return [
    ...new Set([
      ...candidates.map((row) => row.cnpjRoot),
      ...exclusions.map((row) => row.cnpjRoot),
      ...accounts.map((row) => row.legalIdentifier?.slice(0, 8)),
    ]),
  ].filter((root): root is string => Boolean(root));
}

/** What a map place can be told by in the registry: its phone numbers (DDD and number) and words of its name. */
export type CnpjPlaceLookup = {
  state: string;
  /** The folded name of the city it is in. */
  cityKey: string;
  /** Seven-digit CNAE subclasses the company must have; none: any activity, and only a phone can match it. */
  cnaes: string[];
  anyCnae: boolean;
  phones: string[];
  /**
   * ILIKE patterns of the place's name, such as "%SILVA%ADVOGADOS%". Used with CNAEs, which narrow the scan, or, with no
   * CNAE, only when `nameIndexed` says the names have their trigram indexes.
   */
  namePatterns: string[];
  /** The names can be looked up in the whole city with no CNAE: true only when `cnpjNameIndexReady` is. */
  nameIndexed?: boolean;
  /** CEPs (eight digits) of the places: with CNAEs, the companies of the activity at the same CEP. */
  postalCodes?: string[];
  limit: number;
};

/**
 * The active establishments of one city that may be the businesses a map listed there: the same phone, or, among the
 * companies of the activity asked, a name with the same words or the same CEP. The caller decides which one each place is.
 */
export async function cnpjCandidatesForPlaces(
  db: Db,
  lookup: CnpjPlaceLookup,
): Promise<CnpjBaseResult[]> {
  const phones = [...new Set(lookup.phones.filter((phone) => /^\d{10,11}$/.test(phone)))];
  const byName = lookup.cnaes.length > 0 || lookup.nameIndexed === true;
  const patterns = byName ? lookup.namePatterns.slice(0, 600) : [];
  const postalCodes =
    lookup.cnaes.length > 0
      ? [...new Set((lookup.postalCodes ?? []).filter((code) => /^\d{8}$/.test(code)))]
      : [];
  if (phones.length === 0 && patterns.length === 0 && postalCodes.length === 0) return [];
  if (lookup.cnaes.length === 0) return cnpjCandidatesByNameInCity(db, lookup, phones, patterns);
  const where: Prisma.Sql[] = [
    Prisma.sql`e."state" = ${lookup.state}`,
    Prisma.sql`ci."nameKey" = ${lookup.cityKey}`,
  ];
  if (lookup.cnaes.length > 0) {
    where.push(
      lookup.anyCnae
        ? Prisma.sql`(e."mainCnae" = ANY(${lookup.cnaes}::text[]) OR e."secondaryCnaes" && ${lookup.cnaes}::text[])`
        : Prisma.sql`e."mainCnae" = ANY(${lookup.cnaes}::text[])`,
    );
  }
  const matches: Prisma.Sql[] = [];
  if (phones.length > 0) matches.push(Prisma.sql`e."phone" = ANY(${phones}::text[])`);
  if (patterns.length > 0) {
    matches.push(Prisma.sql`e."tradeName" ILIKE ANY(${patterns}::text[])`);
    matches.push(Prisma.sql`c."legalName" ILIKE ANY(${patterns}::text[])`);
  }
  if (postalCodes.length > 0) {
    matches.push(Prisma.sql`e."postalCode" = ANY(${postalCodes}::text[])`);
  }
  where.push(Prisma.sql`(${Prisma.join(matches, " OR ")})`);
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae", e."secondaryCnaes",
      e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
      e."postalCode", e."phone", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE ${Prisma.join(where, " AND ")}
    LIMIT ${lookup.limit}`;
}

/** The columns a candidate carries, from `cnpj_establishments e`, `cnpj_cities ci` and `cnpj_companies c`. */
const CANDIDATE_COLUMNS = Prisma.sql`e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae",
  e."secondaryCnaes", e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
  e."postalCode", e."phone", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"`;

/**
 * With no activity to narrow the scan, a name is looked up through the trigram indexes of the trade names and the legal
 * names, each branch on its own so each uses its index, and only then kept to the city. Without those indexes this
 * scans the whole table: the caller asks `cnpjNameIndexReady` first.
 */
async function cnpjCandidatesByNameInCity(
  db: Db,
  lookup: CnpjPlaceLookup,
  phones: string[],
  patterns: string[],
): Promise<CnpjBaseResult[]> {
  const inCity = Prisma.sql`e."state" = ${lookup.state}
    AND e."cityCode" IN (SELECT "code" FROM "cnpj_cities" WHERE "nameKey" = ${lookup.cityKey})`;
  const branches: Prisma.Sql[] = [];
  if (phones.length > 0) {
    branches.push(Prisma.sql`SELECT e."cnpj" FROM "cnpj_establishments" e
      WHERE ${inCity} AND e."phone" = ANY(${phones}::text[])`);
  }
  if (patterns.length > 0) {
    branches.push(Prisma.sql`SELECT e."cnpj" FROM "cnpj_establishments" e
      WHERE ${inCity} AND e."tradeName" ILIKE ANY(${patterns}::text[])`);
    branches.push(Prisma.sql`SELECT e."cnpj" FROM "cnpj_companies" c
      JOIN "cnpj_establishments" e ON e."root" = c."root"
      WHERE c."legalName" ILIKE ANY(${patterns}::text[]) AND ${inCity}`);
  }
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT ${CANDIDATE_COLUMNS}
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE e."cnpj" IN (${Prisma.join(branches, " UNION ")})
    LIMIT ${lookup.limit}`;
}

/** The trigram indexes that let a name be looked up in a city with no activity chosen. */
const NAME_INDEXES = [
  "cnpj_establishments_tradeName_trgm_idx",
  "cnpj_companies_legalName_trgm_idx",
];
/** How long an answer of "not ready" holds: an index takes a while to build, and the check is a query. */
const NAME_INDEX_RECHECK_MS = 60_000;
const nameIndexChecks = new WeakMap<object, { at: number; ready: boolean }>();

/**
 * Whether the trigram indexes of the registry's names are built and valid. Until they are, a search with no activity
 * chosen does not look names up in a city, since that would read the whole table.
 */
export async function cnpjNameIndexReady(db: Db, now: number = Date.now()): Promise<boolean> {
  const last = nameIndexChecks.get(db);
  if (last && (last.ready || now - last.at < NAME_INDEX_RECHECK_MS)) return last.ready;
  let ready = false;
  try {
    const rows = await db.$queryRaw<{ ready: number }[]>`
      SELECT count(*)::int AS "ready" FROM pg_class c JOIN pg_index i ON i."indexrelid" = c."oid"
      WHERE c."relname" = ANY(${NAME_INDEXES}::text[]) AND i."indisvalid" AND i."indisready"`;
    ready = Number(rows[0]?.ready) === NAME_INDEXES.length;
  } catch {
    ready = false;
  }
  nameIndexChecks.set(db, { at: now, ready });
  return ready;
}
