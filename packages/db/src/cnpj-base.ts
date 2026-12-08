import type { TrafficBand, WebTech } from "@althius/contracts";
import { escapeSearchWildcards } from "@althius/core";
import type { PrismaClient } from "./generated/prisma/client.js";
import { Prisma } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "$executeRaw" | "$queryRaw">;
type ReadDb = Pick<PrismaClient, "$queryRaw">;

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
  emailDomain?: string | null;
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
  const emailDomains = rows.map((row) => row.emailDomain ?? null);
  return db.$executeRaw`
    INSERT INTO "cnpj_establishments" (
      "cnpj", "root", "headOffice", "tradeName", "openedAt", "mainCnae", "secondaryCnaes", "state", "cityCode",
      "street", "number", "complement", "district", "districtKey", "postalCode", "phone", "emailDomain", "updatedAt"
    )
    SELECT t."cnpj", t."root", t."headOffice", t."tradeName", t."openedAt", t."mainCnae",
      CASE WHEN t."secondary" = '' THEN ARRAY[]::TEXT[] ELSE string_to_array(t."secondary", ',') END,
      t."state", t."cityCode", t."street", t."number", t."complement", t."district", t."districtKey",
      t."postalCode", t."phone", t."emailDomain", now()
    FROM unnest(
      ${column(rows, "cnpj")}::text[], ${column(rows, "root")}::text[], ${column(rows, "headOffice")}::bool[],
      ${column(rows, "tradeName")}::text[], ${column(rows, "openedAt")}::text[], ${column(rows, "mainCnae")}::text[],
      ${secondary}::text[], ${column(rows, "state")}::text[], ${column(rows, "cityCode")}::text[],
      ${column(rows, "street")}::text[], ${column(rows, "number")}::text[], ${column(rows, "complement")}::text[],
      ${column(rows, "district")}::text[], ${column(rows, "districtKey")}::text[],
      ${column(rows, "postalCode")}::text[], ${column(rows, "phone")}::text[], ${emailDomains}::text[]
    ) AS t("cnpj", "root", "headOffice", "tradeName", "openedAt", "mainCnae", "secondary", "state", "cityCode",
      "street", "number", "complement", "district", "districtKey", "postalCode", "phone", "emailDomain")
    ON CONFLICT ("cnpj") DO UPDATE SET
      "headOffice" = EXCLUDED."headOffice", "tradeName" = EXCLUDED."tradeName", "openedAt" = EXCLUDED."openedAt",
      "mainCnae" = EXCLUDED."mainCnae", "secondaryCnaes" = EXCLUDED."secondaryCnaes", "state" = EXCLUDED."state",
      "cityCode" = EXCLUDED."cityCode", "street" = EXCLUDED."street", "number" = EXCLUDED."number",
      "complement" = EXCLUDED."complement", "district" = EXCLUDED."district", "districtKey" = EXCLUDED."districtKey",
      "postalCode" = EXCLUDED."postalCode", "phone" = EXCLUDED."phone",
      "emailDomain" = EXCLUDED."emailDomain", "updatedAt" = now()`;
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
  capitalMin?: number | undefined;
  capitalMax?: number | undefined;
  mei?: boolean | undefined;
  simples?: boolean | undefined;
  headOffice?: boolean | undefined;
  openedFrom?: string | undefined;
  openedTo?: string | undefined;
  /** Only establishments with a phone registered in Federal Revenue. */
  hasPhone?: boolean | undefined;
  /** Only establishments with a corporate e-mail domain extracted from the registry. */
  hasEmailDomain?: boolean | undefined;
  /** Only branches in another state than their company's head office: a company reaching a new state. */
  otherStateThanHeadOffice?: boolean | undefined;
  /** Natureza jurídica group: privada (2xxx), publica (1xxx), sem fins lucrativos (3xxx). */
  legalNatureKind?: "privada" | "publica" | "sem_fins_lucrativos" | undefined;
  /** Cadastro situations (02 ativa). The base only stores active rows today. */
  situations?: string[] | undefined;
  /** 14-digit CNPJs or 8-digit roots to keep. */
  cnpjs?: string[] | undefined;
  /** Folded name fragments to match against the legal or trade name. */
  nameKeys?: string[] | undefined;
  partnerNameKey?: string | undefined;
  partnerQualification?: string | undefined;
  /** Partner qualifications, any of them (Lista de Pessoas). */
  partnerQualifications?: string[] | undefined;
  /** Receita age bands of a partner, any of them. */
  partnerAgeBands?: string[] | undefined;
  /** Only companies with at least one Receita partner (Lista de Pessoas). */
  hasPartners?: boolean | undefined;
  partnerCountMin?: number | undefined;
  partnerCountMax?: number | undefined;
  foreignPartner?: boolean | undefined;
  branchCountMin?: number | undefined;
  branchCountMax?: number | undefined;
  /** 14-digit CNPJ whose municipality is the centre of a radius search, in km. */
  radiusFromCnpj?: string | undefined;
  radiusKm?: number | undefined;
  employeesMin?: number | undefined;
  employeesMax?: number | undefined;
  simplesAnnex?: number[] | undefined;
  hasDebt?: boolean | undefined;
  debtKind?: "fgts" | "previdenciaria" | "naoPrevidenciaria" | undefined;
  debtMin?: number | undefined;
  importer?: boolean | undefined;
  exporter?: boolean | undefined;
  tradeYear?: number | undefined;
  hasWebsite?: boolean | undefined;
  hasInstagram?: boolean | undefined;
  hasLinkedin?: boolean | undefined;
  hasFacebook?: boolean | undefined;
  /** Any of these channels (OU): at least one of them was found for the company. */
  socialAny?: ("website" | "instagram" | "linkedin" | "facebook")[] | undefined;
  /** Website audience ranking band (OU): any of these Tranco / Cloudflare Radar tiers. */
  trafficBand?: TrafficBand[] | undefined;
  /** Website technologies detected on the homepage (OU): companies using any of these. */
  techs?: WebTech[] | undefined;
  /** Only companies whose website has already been analyzed into company_web_signals. */
  hasWebsiteSignals?: boolean | undefined;
  /** Lower-case fragment of the company's site or registry e-mail domain. */
  domainKey?: string | undefined;
  /** Several states at once; combined with `state` when both are set. */
  states?: string[] | undefined;
  /** Eight-digit CEPs to keep. */
  postalCodes?: string[] | undefined;
  /** Centre of a radius search when no `radiusFromCnpj` is given. */
  radiusLat?: number | undefined;
  radiusLng?: number | undefined;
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
/**
 * How far past a box a municipality's centroid may lie and still hold points inside it: a CEP
 * centroid sits in its own municipality, and all but a few vast northern municipalities reach
 * less than this from their centroid.
 */
export const GEO_CITY_MARGIN_DEG = 0.75;

/**
 * Keeps only establishments of municipalities near a box, read from the municipality centroids, so a
 * map, radar or corridor query reaches the (city, CNAE) indexes instead of every row in the country.
 */
export function geoCityPrefilter(box: {
  south: number;
  west: number;
  north: number;
  east: number;
}): Prisma.Sql {
  const m = GEO_CITY_MARGIN_DEG;
  return Prisma.sql`e."cityCode" = ANY(ARRAY(
    SELECT g."code" FROM "cnpj_city_geo" g
    WHERE g."lat" BETWEEN ${box.south - m} AND ${box.north + m}
      AND g."lng" BETWEEN ${box.west - m} AND ${box.east + m}))`;
}

export type CnpjBaseWhereOptions = {
  cnaeMode?: "main" | "secondary" | undefined;
  domainMode?: "emailDomain" | "enrichmentWebsite" | undefined;
  /** Forces Postgres off the global emailDomain trigram index for dense fragments so newest-first B-tree indexes win. */
  bypassDomainTrgm?: boolean | undefined;
};

/**
 * Shared WHERE of a company-base search, also used by Descoberta map and radar queries.
 */
export function buildCnpjBaseWhere(
  query: CnpjBaseQuery,
  options: CnpjBaseWhereOptions = {},
): {
  where: Prisma.Sql;
  needsCompanyJoin: boolean;
} {
  const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (query.cnaes.length > 0) {
    if (options.cnaeMode === "main") {
      where.push(Prisma.sql`e."mainCnae" = ANY(${query.cnaes}::text[])`);
    } else if (options.cnaeMode === "secondary") {
      where.push(Prisma.sql`e."secondaryCnaes" && ${query.cnaes}::text[]`);
    } else {
      where.push(
        query.anyCnae
          ? Prisma.sql`(e."mainCnae" = ANY(${query.cnaes}::text[]) OR e."secondaryCnaes" && ${query.cnaes}::text[])`
          : Prisma.sql`e."mainCnae" = ANY(${query.cnaes}::text[])`,
      );
    }
  }
  if (query.otherStateThanHeadOffice) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_establishments" h
      WHERE h."root" = e."root" AND h."headOffice" AND h."state" <> e."state"
    )`);
  }
  const states = [...new Set([...(query.state ? [query.state] : []), ...(query.states ?? [])])];
  if (states.length === 1) where.push(Prisma.sql`e."state" = ${states[0]}`);
  else if (states.length > 1) where.push(Prisma.sql`e."state" = ANY(${states}::text[])`);
  if (query.postalCodes && query.postalCodes.length > 0) {
    where.push(Prisma.sql`e."postalCode" = ANY(${query.postalCodes}::text[])`);
  }
  // City names resolve to their codes once (a small table), so the establishment indexes on the city code
  // apply instead of joining every row to the city list first.
  const cityCodesOf = (keys: Prisma.Sql) =>
    Prisma.sql`ARRAY(SELECT cc."code" FROM "cnpj_cities" cc WHERE cc."nameKey" = ANY(${keys}::text[]))`;
  const places = query.cityPlaces ?? [];
  if (query.cityKeys.length > 0 || places.length > 0) {
    where.push(
      Prisma.sql`(${Prisma.join(
        [
          ...(query.cityKeys.length > 0
            ? [Prisma.sql`e."cityCode" = ANY(${cityCodesOf(Prisma.sql`${query.cityKeys}`)})`]
            : []),
          ...places.map(
            (place) =>
              Prisma.sql`(e."cityCode" = ANY(${cityCodesOf(Prisma.sql`${[place.key]}`)}) AND e."state" = ${place.state})`,
          ),
        ],
        " OR ",
      )})`,
    );
  }
  if (query.excludeCityKeys.length > 0) {
    where.push(
      Prisma.sql`NOT (e."cityCode" = ANY(${cityCodesOf(Prisma.sql`${query.excludeCityKeys}`)}))`,
    );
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
  if (query.capitalMin !== undefined) {
    where.push(Prisma.sql`c."capital" >= ${query.capitalMin}`);
  }
  if (query.capitalMax !== undefined) {
    where.push(Prisma.sql`c."capital" <= ${query.capitalMax}`);
  }
  if (query.mei === true) {
    where.push(Prisma.sql`c."mei" = true`);
  } else if (query.mei === false) {
    where.push(Prisma.sql`c."mei" IS NOT TRUE`);
  }
  if (query.simples !== undefined) {
    where.push(Prisma.sql`c."simples" IS NOT DISTINCT FROM ${query.simples}`);
  }
  if (query.headOffice !== undefined) where.push(Prisma.sql`e."headOffice" = ${query.headOffice}`);
  if (query.hasPhone === true) {
    where.push(Prisma.sql`e."phone" IS NOT NULL AND e."phone" <> ''`);
  }
  if (query.hasEmailDomain === true) {
    where.push(Prisma.sql`e."emailDomain" IS NOT NULL AND e."emailDomain" <> ''`);
  }
  if (query.openedFrom) where.push(Prisma.sql`e."openedAt" >= ${query.openedFrom}`);
  if (query.openedTo) where.push(Prisma.sql`e."openedAt" <= ${query.openedTo}`);
  if (query.legalNatureKind) {
    const prefix = { privada: "2", publica: "1", sem_fins_lucrativos: "3" }[query.legalNatureKind];
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_legal_natures" ln
      WHERE ln."root" = e."root" AND ln."code" LIKE ${`${prefix}%`}
    )`);
  }
  if (query.situations && query.situations.length > 0) {
    where.push(Prisma.sql`e."situation" = ANY(${query.situations}::text[])`);
  }
  if (query.cnpjs && query.cnpjs.length > 0) {
    const full = query.cnpjs.filter((value) => value.length === 14);
    const roots = query.cnpjs.filter((value) => value.length === 8);
    const parts: Prisma.Sql[] = [];
    if (full.length > 0) parts.push(Prisma.sql`e."cnpj" = ANY(${full}::text[])`);
    if (roots.length > 0) parts.push(Prisma.sql`e."root" = ANY(${roots}::text[])`);
    if (parts.length > 0) where.push(Prisma.sql`(${Prisma.join(parts, " OR ")})`);
  }
  if (query.nameKeys && query.nameKeys.length > 0) {
    const parts = query.nameKeys.map(
      (key) =>
        Prisma.sql`(strpos(lower(c."legalName"), ${key}) > 0 OR strpos(lower(coalesce(e."tradeName", '')), ${key}) > 0 OR strpos(e."districtKey", ${key}) > 0)`,
    );
    where.push(Prisma.sql`(${Prisma.join(parts, " OR ")})`);
  }
  if (query.partnerNameKey) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_partners" p
      WHERE p."root" = e."root" AND strpos(p."nameKey", ${query.partnerNameKey}) > 0
    )`);
  }
  if (query.partnerQualification) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_partners" p
      WHERE p."root" = e."root" AND p."qualification" = ${query.partnerQualification}
    )`);
  }
  if (
    query.hasPartners === true ||
    (query.partnerQualifications && query.partnerQualifications.length > 0) ||
    (query.partnerAgeBands && query.partnerAgeBands.length > 0)
  ) {
    const parts: Prisma.Sql[] = [Prisma.sql`p."root" = e."root"`];
    if (query.partnerQualifications && query.partnerQualifications.length > 0) {
      parts.push(Prisma.sql`p."qualification" = ANY(${query.partnerQualifications}::text[])`);
    }
    if (query.partnerAgeBands && query.partnerAgeBands.length > 0) {
      parts.push(Prisma.sql`p."ageBand" = ANY(${query.partnerAgeBands}::text[])`);
    }
    where.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "cnpj_partners" p WHERE ${Prisma.join(parts, " AND ")})`,
    );
  }
  if (query.foreignPartner === true) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "cnpj_partners" p WHERE p."root" = e."root" AND p."foreign" = true
    )`);
  } else if (query.foreignPartner === false) {
    where.push(Prisma.sql`NOT EXISTS (
      SELECT 1 FROM "cnpj_partners" p WHERE p."root" = e."root" AND p."foreign" = true
    )`);
  }
  if (query.partnerCountMin !== undefined || query.partnerCountMax !== undefined) {
    const countSql = Prisma.sql`(SELECT COUNT(*) FROM "cnpj_partners" p WHERE p."root" = e."root")`;
    if (query.partnerCountMin !== undefined)
      where.push(Prisma.sql`${countSql} >= ${query.partnerCountMin}`);
    if (query.partnerCountMax !== undefined)
      where.push(Prisma.sql`${countSql} <= ${query.partnerCountMax}`);
  }
  if (query.branchCountMin !== undefined || query.branchCountMax !== undefined) {
    const countSql = Prisma.sql`(SELECT COUNT(*) FROM "cnpj_establishments" b WHERE b."root" = e."root" AND b."headOffice" = false)`;
    if (query.branchCountMin !== undefined)
      where.push(Prisma.sql`${countSql} >= ${query.branchCountMin}`);
    if (query.branchCountMax !== undefined)
      where.push(Prisma.sql`${countSql} <= ${query.branchCountMax}`);
  }
  if (query.radiusFromCnpj && query.radiusKm !== undefined && query.radiusKm > 0) {
    where.push(Prisma.sql`EXISTS (
      SELECT 1
      FROM "cnpj_establishments" ref
      JOIN "cnpj_city_geo" origin ON origin."code" = ref."cityCode"
      JOIN "cnpj_city_geo" here ON here."code" = e."cityCode"
      WHERE ref."cnpj" = ${query.radiusFromCnpj}
        AND 6371 * acos(LEAST(1, GREATEST(-1,
          cos(radians(origin."lat")) * cos(radians(here."lat")) *
          cos(radians(here."lng") - radians(origin."lng")) +
          sin(radians(origin."lat")) * sin(radians(here."lat"))
        ))) <= ${query.radiusKm}
    )`);
  } else if (
    query.radiusLat !== undefined &&
    query.radiusLng !== undefined &&
    query.radiusKm !== undefined &&
    query.radiusKm > 0
  ) {
    const dLat = query.radiusKm / 110.57;
    const dLng =
      query.radiusKm / (111.32 * Math.max(0.05, Math.cos((query.radiusLat * Math.PI) / 180)));
    where.push(
      geoCityPrefilter({
        south: query.radiusLat - dLat,
        north: query.radiusLat + dLat,
        west: query.radiusLng - dLng,
        east: query.radiusLng + dLng,
      }),
    );
    // Coordinates from the row's own CEP and city (both in the geo indexes), never a second read of the row.
    where.push(Prisma.sql`EXISTS (
      SELECT 1
      FROM (SELECT COALESCE(cep."lat", geo."lat") AS lat, COALESCE(cep."lng", geo."lng") AS lng
            FROM (SELECT e."postalCode" AS pc, e."cityCode" AS cc) k
            LEFT JOIN "cep_geo" cep ON cep."cep" = k.pc
            LEFT JOIN "cnpj_city_geo" geo ON geo."code" = k.cc) pt
      WHERE pt.lat IS NOT NULL
        AND pt.lat BETWEEN ${query.radiusLat - dLat} AND ${query.radiusLat + dLat}
        AND pt.lng BETWEEN ${query.radiusLng - dLng} AND ${query.radiusLng + dLng}
        AND 6371 * acos(LEAST(1, GREATEST(-1,
          cos(radians(${query.radiusLat})) * cos(radians(pt.lat)) *
          cos(radians(pt.lng) - radians(${query.radiusLng})) +
          sin(radians(${query.radiusLat})) * sin(radians(pt.lat))
        ))) <= ${query.radiusKm}
    )`);
  }
  if (query.simplesAnnex && query.simplesAnnex.length > 0) {
    where.push(Prisma.sql`COALESCE(
      (SELECT a."annex" FROM "simples_annex_prefixes" a WHERE a."prefix" = left(e."mainCnae", 4)),
      (SELECT a."annex" FROM "simples_annex_prefixes" a WHERE a."prefix" = left(e."mainCnae", 3)),
      (SELECT a."annex" FROM "simples_annex_prefixes" a WHERE a."prefix" = left(e."mainCnae", 2))
    ) = ANY(${query.simplesAnnex}::int[])`);
  }
  if (query.employeesMin !== undefined || query.employeesMax !== undefined) {
    const bandMin = Prisma.sql`CASE
      WHEN c."mei" IS TRUE THEN 1
      WHEN c."size" = '01' AND left(e."mainCnae", 2) BETWEEN '05' AND '33' THEN 1
      WHEN c."size" = '01' THEN 1
      WHEN c."size" = '03' AND left(e."mainCnae", 2) BETWEEN '05' AND '33' THEN 20
      WHEN c."size" = '03' THEN 10
      WHEN c."size" = '05' AND left(e."mainCnae", 2) BETWEEN '05' AND '33' THEN 100
      WHEN c."size" = '05' THEN 50
      ELSE NULL
    END`;
    const bandMax = Prisma.sql`CASE
      WHEN c."mei" IS TRUE THEN 1
      WHEN c."size" = '01' AND left(e."mainCnae", 2) BETWEEN '05' AND '33' THEN 19
      WHEN c."size" = '01' THEN 9
      WHEN c."size" = '03' AND left(e."mainCnae", 2) BETWEEN '05' AND '33' THEN 99
      WHEN c."size" = '03' THEN 49
      WHEN c."size" = '05' THEN 999999
      ELSE NULL
    END`;
    if (query.employeesMin !== undefined) {
      where.push(Prisma.sql`(${bandMax} IS NULL OR ${bandMax} >= ${query.employeesMin})`);
    }
    if (query.employeesMax !== undefined) {
      where.push(Prisma.sql`(${bandMin} IS NULL OR ${bandMin} <= ${query.employeesMax})`);
    }
  }
  if (query.hasDebt === true || query.debtKind || query.debtMin !== undefined) {
    const amountByKind = {
      fgts: Prisma.sql`d."fgts"`,
      previdenciaria: Prisma.sql`d."previdenciaria"`,
      naoPrevidenciaria: Prisma.sql`d."naoPrevidenciaria"`,
    };
    const amount =
      (query.debtKind ? amountByKind[query.debtKind] : undefined) ?? Prisma.sql`d."total"`;
    const min = query.debtMin ?? 0;
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "pgfn_debts" d WHERE d."cnpj" = e."cnpj" AND ${amount} > ${min}
    )`);
  } else if (query.hasDebt === false) {
    where.push(Prisma.sql`NOT EXISTS (SELECT 1 FROM "pgfn_debts" d WHERE d."cnpj" = e."cnpj")`);
  }
  if (query.importer === true || query.exporter === true) {
    const year = query.tradeYear;
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "trade_companies" t
      WHERE t."cnpj" = e."cnpj"
        AND (${year ?? null}::int IS NULL OR t."year" = ${year ?? null})
        AND (${query.importer === true}::bool IS NOT TRUE OR t."importer" = true)
        AND (${query.exporter === true}::bool IS NOT TRUE OR t."exporter" = true)
    )`);
  }
  // Enrichment is a small table next to the base. A plain semi-join lets the planner start from it when few companies
  // match (a site and an Instagram) and walk the newest-first index when many do. Listing the keys into an array
  // (`= ANY(ARRAY(...))`) hid their number: every establishment was compared with the whole list, and a search for a
  // site and an Instagram took eighteen seconds where this takes a few milliseconds.
  const enrichedWith = (condition: Prisma.Sql) =>
    Prisma.sql`e."cnpj" IN (SELECT en."cnpj" FROM "company_enrichments" en WHERE ${condition})`;
  const channelHas = {
    website: Prisma.sql`en."website" <> ''`,
    instagram: Prisma.sql`en."instagram" <> ''`,
    linkedin: Prisma.sql`en."linkedin" <> ''`,
    facebook: Prisma.sql`en."facebook" <> ''`,
  } as const;
  if (query.hasWebsite === true) where.push(enrichedWith(channelHas.website));
  if (query.hasInstagram === true) where.push(enrichedWith(channelHas.instagram));
  if (query.hasLinkedin === true) where.push(enrichedWith(channelHas.linkedin));
  if (query.hasFacebook === true) where.push(enrichedWith(channelHas.facebook));
  if (query.socialAny && query.socialAny.length > 0) {
    where.push(
      enrichedWith(
        Prisma.sql`(${Prisma.join(
          query.socialAny.map((channel) => channelHas[channel]),
          " OR ",
        )})`,
      ),
    );
  }
  const webSignalParts: Prisma.Sql[] = [];
  if (query.trafficBand && query.trafficBand.length > 0) {
    webSignalParts.push(Prisma.sql`ws."trafficBand" = ANY(${query.trafficBand}::text[])`);
  }
  if (query.techs && query.techs.length > 0) {
    webSignalParts.push(Prisma.sql`ws."techs" && ${query.techs}::text[]`);
  }
  if (webSignalParts.length > 0 || query.hasWebsiteSignals === true) {
    const cond =
      webSignalParts.length > 0 ? Prisma.join(webSignalParts, " AND ") : Prisma.sql`TRUE`;
    where.push(
      Prisma.sql`e."cnpj" IN (SELECT ws."cnpj" FROM "company_web_signals" ws WHERE ${cond})`,
    );
  }
  if (query.domainKey) {
    const pattern = `%${escapeSearchWildcards(query.domainKey)}%`;
    // Partial trigram index `cnpj_establishments_emailDomain_trgm_idx` is predicated on `WHERE "emailDomain" IS NOT NULL`.
    // When a fragment is globally dense (e.g. "contab"), bypassing the trigram lets Postgres walk state/openedAt B-trees.
    const emailMatch = options.bypassDomainTrgm
      ? Prisma.sql`(e."emailDomain" IS NOT NULL AND (lower(e."emailDomain") || '') LIKE ${pattern})`
      : Prisma.sql`(e."emailDomain" IS NOT NULL AND lower(e."emailDomain") LIKE ${pattern})`;
    const websiteMatch = enrichedWith(
      Prisma.sql`en."website" IS NOT NULL AND lower(en."website") LIKE ${pattern}`,
    );
    if (options.domainMode === "emailDomain") {
      where.push(emailMatch);
    } else if (options.domainMode === "enrichmentWebsite") {
      where.push(websiteMatch);
    } else {
      where.push(Prisma.sql`(${emailMatch} OR ${websiteMatch})`);
    }
  }
  if (query.knownRoots.length > 0) {
    where.push(Prisma.sql`NOT (e."root" = ANY(${query.knownRoots}::text[]))`);
  }
  const needsCompanyJoin =
    query.sizes.length > 0 ||
    query.capitalMin !== undefined ||
    query.capitalMax !== undefined ||
    query.mei !== undefined ||
    query.simples !== undefined ||
    (query.nameKeys?.length ?? 0) > 0 ||
    query.employeesMin !== undefined ||
    query.employeesMax !== undefined;
  return { where: Prisma.join(where, " AND "), needsCompanyJoin };
}

/**
 * Whether the query asks for companies with an active PGFN debt. Brand-new establishments almost never appear
 * in PGFN yet, so walking `openedAt DESC` probes hundreds of thousands of recent CNPJs and hits timeouts;
 * walking the exact same composite indexes backwards (`openedAt ASC NULLS FIRST, cnpj DESC`) lands directly
 * in older establishments where PGFN hit rates are high.
 */
export function isDebtPositiveQuery(
  query: Pick<CnpjBaseQuery, "hasDebt" | "debtKind" | "debtMin">,
): boolean {
  return query.hasDebt === true || Boolean(query.debtKind) || query.debtMin !== undefined;
}

export async function searchCnpjBase(db: Db, query: CnpjBaseQuery): Promise<CnpjBaseResult[]> {
  const { where, needsCompanyJoin } = buildCnpjBaseWhere(query);
  const companyJoin = needsCompanyJoin
    ? Prisma.sql`JOIN "cnpj_companies" c ON c."root" = e."root"`
    : Prisma.sql`LEFT JOIN "cnpj_companies" c ON c."root" = e."root"`;
  const orderBy = isDebtPositiveQuery(query)
    ? Prisma.sql`ORDER BY e."openedAt" ASC NULLS FIRST, e."cnpj" DESC`
    : Prisma.sql`ORDER BY e."openedAt" DESC NULLS LAST, e."cnpj"`;
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae", e."secondaryCnaes",
      e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
      e."postalCode", e."phone", e."emailDomain", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    ${companyJoin}
    WHERE ${where}
    ${orderBy}
    LIMIT ${query.limit}`;
}

/** The CNPJ roots of the workspace's accounts (Minhas Contas). */
export async function accountCnpjRoots(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
): Promise<string[]> {
  const accounts = await prisma.targetAccount.findMany({
    where: { spaceId, legalIdentifier: { not: null } },
    select: { legalIdentifier: true },
  });
  return [
    ...new Set(
      accounts
        .map((row) => row.legalIdentifier?.replace(/\D/g, "").slice(0, 8))
        .filter((root): root is string => Boolean(root && root.length === 8)),
    ),
  ];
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
  /** Two-letter state code; when omitted, searches across all states (only with indexed names, CNAEs or phones). */
  state?: string | undefined;
  /** Folded name of the city to narrow to; when omitted, looks across the whole state/country. */
  cityKey?: string | undefined;
  /** Seven-digit CNAE subclasses the company must have; none: any activity. */
  cnaes: string[];
  anyCnae: boolean;
  phones: string[];
  /**
   * ILIKE patterns of the place's name, such as "%SILVA%ADVOGADOS%". Used with CNAEs or when `nameIndexed` says the
   * names have their trigram indexes.
   */
  namePatterns: string[];
  /** The names can be looked up across the table via trigram GIN indexes: true only when `cnpjNameIndexReady` is. */
  nameIndexed?: boolean;
  /** CEPs (eight digits) of the places: with CNAEs, the companies of the activity at the same CEP. */
  postalCodes?: string[];
  limit: number;
};

/** The columns a candidate carries, from `cnpj_establishments e`, `cnpj_cities ci` and `cnpj_companies c`. */
const CANDIDATE_COLUMNS = Prisma.sql`e."cnpj", e."root", e."headOffice", e."tradeName", e."openedAt", e."mainCnae",
  e."secondaryCnaes", e."state", e."cityCode", e."street", e."number", e."complement", e."district", e."districtKey",
  e."postalCode", e."phone", e."emailDomain", ci."name" AS "cityName", c."legalName", c."size", c."capital", c."simples", c."mei"`;

/** Name patterns asked per query: one ILIKE ANY over a whole batch of names makes Postgres bitmap-scan millions of rows. */
const NAME_PATTERNS_PER_QUERY = 12;
/** Chunk queries running at once against the base. */
const NAME_QUERY_CONCURRENCY = 3;
/** How long one chunk may run on the server before Postgres cancels it, so a generic name never holds a search. */
const NAME_QUERY_TIMEOUT_MS = 15_000;

/**
 * Active establishments that may correspond to places/ads/jobs discovered externally: each lookup strategy (phone, CEP,
 * tradeName trigram, legalName trigram) runs as its own UNION branch so Postgres always uses the dedicated index instead
 * of falling back to slow full-table scans when cross-table OR conditions meet broad CNAE prefixes. A long list of names
 * is asked in small chunks, each cancelled server-side after a timeout, and the answers are merged.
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
  if (patterns.length <= NAME_PATTERNS_PER_QUERY) {
    return candidatesQuery(db, lookup, phones, postalCodes, patterns);
  }

  const chunks: string[][] = [];
  for (let i = 0; i < patterns.length; i += NAME_PATTERNS_PER_QUERY) {
    chunks.push(patterns.slice(i, i + NAME_PATTERNS_PER_QUERY));
  }
  const answers: CnpjBaseResult[][] = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++;
      const chunk = chunks[index] ?? [];
      answers[index] = await withStatementTimeout(db, NAME_QUERY_TIMEOUT_MS, (tx) =>
        candidatesQuery(
          tx,
          lookup,
          index === 0 ? phones : [],
          index === 0 ? postalCodes : [],
          chunk,
        ),
      ).catch(() => []);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(NAME_QUERY_CONCURRENCY, chunks.length) }, () => worker()),
  );
  const seen = new Set<string>();
  const merged: CnpjBaseResult[] = [];
  for (const rows of answers) {
    for (const row of rows ?? []) {
      if (seen.has(row.cnpj)) continue;
      seen.add(row.cnpj);
      merged.push(row);
    }
  }
  return merged.slice(0, lookup.limit);
}

/** Runs a read with a server-side statement timeout when the client can open a transaction; plainly otherwise. */
async function withStatementTimeout<T>(
  db: Db,
  timeoutMs: number,
  read: (tx: Db) => Promise<T>,
): Promise<T> {
  const transactional = db as Db & {
    $transaction?: (
      run: (tx: Db) => Promise<T>,
      options?: { timeout?: number; maxWait?: number },
    ) => Promise<T>;
  };
  if (typeof transactional.$transaction !== "function") return read(db);
  return transactional.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
      return read(tx);
    },
    { timeout: timeoutMs + 5_000, maxWait: 10_000 },
  );
}

async function candidatesQuery(
  db: Db,
  lookup: CnpjPlaceLookup,
  phones: string[],
  postalCodes: string[],
  patterns: string[],
): Promise<CnpjBaseResult[]> {
  const placeTerms: Prisma.Sql[] = [];
  if (lookup.state) placeTerms.push(Prisma.sql`e."state" = ${lookup.state}`);
  if (lookup.cityKey) {
    placeTerms.push(
      Prisma.sql`e."cityCode" IN (SELECT "code" FROM "cnpj_cities" WHERE "nameKey" = ${lookup.cityKey})`,
    );
  }
  if (lookup.cnaes.length > 0) {
    placeTerms.push(
      lookup.anyCnae
        ? Prisma.sql`(e."mainCnae" = ANY(${lookup.cnaes}::text[]) OR e."secondaryCnaes" && ${lookup.cnaes}::text[])`
        : Prisma.sql`e."mainCnae" = ANY(${lookup.cnaes}::text[])`,
    );
  }
  const baseWhere = placeTerms.length > 0 ? Prisma.join(placeTerms, " AND ") : Prisma.sql`TRUE`;

  const branches: Prisma.Sql[] = [];
  if (phones.length > 0) {
    branches.push(Prisma.sql`(SELECT e."cnpj" FROM "cnpj_establishments" e
      WHERE ${baseWhere} AND e."phone" = ANY(${phones}::text[])
      LIMIT ${lookup.limit})`);
  }
  if (postalCodes.length > 0) {
    branches.push(Prisma.sql`(SELECT e."cnpj" FROM "cnpj_establishments" e
      WHERE ${baseWhere} AND e."postalCode" = ANY(${postalCodes}::text[])
      LIMIT ${lookup.limit})`);
  }
  if (patterns.length > 0) {
    branches.push(Prisma.sql`(SELECT e."cnpj" FROM "cnpj_establishments" e
      WHERE ${baseWhere} AND e."tradeName" ILIKE ANY(${patterns}::text[])
      LIMIT ${lookup.limit})`);
    branches.push(Prisma.sql`(SELECT e."cnpj" FROM "cnpj_companies" c
      JOIN "cnpj_establishments" e ON e."root" = c."root"
      WHERE c."legalName" ILIKE ANY(${patterns}::text[]) AND ${baseWhere}
      LIMIT ${lookup.limit})`);
  }
  if (branches.length === 0) return [];
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT ${CANDIDATE_COLUMNS}
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE e."cnpj" IN (${Prisma.join(branches, " UNION ")})
    LIMIT ${lookup.limit}`;
}

/** Finds distinct CNPJ roots registered in Federal Revenue with a corporate email on the given domain. */
export async function cnpjRootsByEmailDomain(
  db: ReadDb,
  emailDomain: string,
  limit = 10,
): Promise<string[]> {
  const clean = emailDomain
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (!clean) return [];
  const rows = await db.$queryRaw<{ root: string }[]>`
    SELECT DISTINCT "root"
    FROM "cnpj_establishments"
    WHERE "emailDomain" = ${clean}
    LIMIT ${limit}`;
  return rows.map((row) => row.root);
}

/** Loads active establishment + company records matching any of the given 8-digit CNPJ roots (head offices first). */
export async function cnpjEstablishmentsByRoots(
  db: ReadDb,
  roots: string[],
  limit = 20,
): Promise<CnpjBaseResult[]> {
  const clean = [
    ...new Set(roots.map((r) => r.replace(/\D/g, "").slice(0, 8)).filter((r) => r.length === 8)),
  ];
  if (clean.length === 0) return [];
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT ${CANDIDATE_COLUMNS}
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE e."root" = ANY(${clean}::text[])
    ORDER BY e."headOffice" DESC, e."cnpj" ASC
    LIMIT ${limit}`;
}

/** Loads active establishment + company records matching any exact 14-digit CNPJ. */
export async function cnpjEstablishmentsByCnpjs(
  db: ReadDb,
  cnpjs: string[],
): Promise<CnpjBaseResult[]> {
  const clean = [...new Set(cnpjs.map((c) => c.replace(/\D/g, "")).filter((c) => c.length === 14))];
  if (clean.length === 0) return [];
  return db.$queryRaw<CnpjBaseResult[]>`
    SELECT ${CANDIDATE_COLUMNS}
    FROM "cnpj_establishments" e
    JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE e."cnpj" = ANY(${clean}::text[])
    ORDER BY e."headOffice" DESC, e."cnpj" ASC`;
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

/** The newest import that finished, with the states it covered (none: all of Brazil), or null when there is none. */
export async function latestFinishedCnpjImport(db: Db): Promise<{
  id: string;
  month: string;
  states: string[];
  rows: number;
  finishedAt?: Date;
} | null> {
  const rows = await db.$queryRaw<
    { id: string; month: string; states: string[]; rows: number; finishedAt: Date }[]
  >`
    SELECT "id", "month", "states", "rows", "finishedAt" FROM "cnpj_base_imports"
    WHERE "finishedAt" IS NOT NULL ORDER BY "month" DESC, "finishedAt" DESC LIMIT 1`;
  return rows[0] ?? null;
}

/** Whether an import started in the last `withinMs` has not finished: another process is probably still reading. */
export async function cnpjImportRunning(db: Db, withinMs: number): Promise<boolean> {
  const rows = await db.$queryRaw<{ one: number }[]>`
    SELECT 1 AS one FROM "cnpj_base_imports"
    WHERE "finishedAt" IS NULL AND "startedAt" > now() - make_interval(secs => ${withinMs / 1000})
    LIMIT 1`;
  return rows.length > 0;
}

/** A finished import that read less than this share of the rows of the one before it is not trusted to say what closed. */
const SWEEP_MIN_SHARE_OF_PREVIOUS = 0.5;
/** The sweep goes through the CNPJ in ranges of its first digits, each answered by the primary key. */
const SWEEP_PREFIXES = Array.from({ length: 1000 }, (_, index) => String(index).padStart(3, "0"));

/**
 * After a complete import, removes what the month's data no longer lists: establishments no row of that import touched
 * (every row an import writes gets the import's time, so one older than the import's start was not in the month's file:
 * closed, suspended or moved out of the active ones), then the companies left with no establishment. A state-limited
 * import removes only within its states. An import that read under half the rows of the previous one for the same states
 * is taken for a truncated download and removes nothing.
 */
export async function sweepCnpjBase(
  db: Db,
  importId: string,
): Promise<{ establishments: number; companies: number } | { skipped: string }> {
  const imports = await db.$queryRaw<{ states: string[]; rows: number; finishedAt: Date | null }[]>`
    SELECT "states", "rows", "finishedAt" FROM "cnpj_base_imports" WHERE "id" = ${importId}`;
  const current = imports[0];
  if (!current?.finishedAt) return { skipped: "the import is not finished" };
  const previous = await db.$queryRaw<{ rows: number }[]>`
    SELECT "rows" FROM "cnpj_base_imports"
    WHERE "finishedAt" IS NOT NULL AND "id" <> ${importId} AND "states" = ${current.states}::text[]
      AND "finishedAt" < (SELECT "finishedAt" FROM "cnpj_base_imports" WHERE "id" = ${importId})
    ORDER BY "finishedAt" DESC LIMIT 1`;
  const before = previous[0]?.rows ?? 0;
  if (before > 0 && current.rows < before * SWEEP_MIN_SHARE_OF_PREVIOUS) {
    return { skipped: `it read ${current.rows} rows, the previous one ${before}` };
  }
  const everywhere = current.states.length === 0;
  let establishments = 0;
  for (const [index, prefix] of SWEEP_PREFIXES.entries()) {
    const next = SWEEP_PREFIXES[index + 1];
    establishments += Number(
      next
        ? await db.$executeRaw`
            DELETE FROM "cnpj_establishments"
            WHERE "cnpj" >= ${prefix} AND "cnpj" < ${next}
              AND "updatedAt" < (SELECT "startedAt" FROM "cnpj_base_imports" WHERE "id" = ${importId})
              AND (${everywhere}::bool OR "state" = ANY(${current.states}::text[]))`
        : await db.$executeRaw`
            DELETE FROM "cnpj_establishments"
            WHERE "cnpj" >= ${prefix}
              AND "updatedAt" < (SELECT "startedAt" FROM "cnpj_base_imports" WHERE "id" = ${importId})
              AND (${everywhere}::bool OR "state" = ANY(${current.states}::text[]))`,
    );
  }
  let companies = 0;
  for (const [index, prefix] of SWEEP_PREFIXES.entries()) {
    const next = SWEEP_PREFIXES[index + 1];
    companies += Number(
      next
        ? await db.$executeRaw`
            DELETE FROM "cnpj_companies" c
            WHERE c."root" >= ${prefix} AND c."root" < ${next}
              AND NOT EXISTS (SELECT 1 FROM "cnpj_establishments" e WHERE e."root" = c."root")`
        : await db.$executeRaw`
            DELETE FROM "cnpj_companies" c
            WHERE c."root" >= ${prefix}
              AND NOT EXISTS (SELECT 1 FROM "cnpj_establishments" e WHERE e."root" = c."root")`,
    );
  }
  return { establishments, companies };
}

const CNPJ_PLACEHOLDER_NAME = /^(?:cnpj\s*)[\d./-]{8,20}$|^[\d./-]{8,20}$/i;
const PLACEHOLDER_COMPANY_NAMES = new Set([
  "***",
  "**",
  "*",
  "-",
  "--",
  "---",
  "N/A",
  "NA",
  "NONE",
  "NULL",
  "SEM NOME",
  "SEM NOME FANTASIA",
  "NAO INFORMADO",
  "INFORMACAO NAO DISPONIVEL",
]);
const KEEP_UPPER_WORDS = new Set([
  "LTDA",
  "ME",
  "EPP",
  "EIRELI",
  "SA",
  "S/A",
  "S.A.",
  "S.A",
  "BR",
  "TI",
  "SP",
  "RJ",
  "MG",
  "RS",
  "PR",
  "SC",
  "DF",
  "II",
  "III",
]);
const LOWER_CONNECTORS = new Set(["DE", "DA", "DO", "DAS", "DOS", "E", "EM", "COM", "PARA", "POR"]);

/** Whether an account name is empty, a Federal Revenue placeholder (***, SEM NOME), or only a raw CNPJ string. */
export function isCnpjPlaceholderName(name: string | null | undefined): boolean {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  if (CNPJ_PLACEHOLDER_NAME.test(trimmed)) return true;
  const folded = trimmed.toLocaleUpperCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
  return PLACEHOLDER_COMPANY_NAMES.has(folded);
}

function titleCaseRegistryName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (KEEP_UPPER_WORDS.has(upper)) return upper;
      if (index > 0 && LOWER_CONNECTORS.has(upper)) return upper.toLowerCase();
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export type ResolvedCnpjAccountInfo = {
  name: string;
  legalName: string | null;
  domain: string | null;
  location: {
    country: string;
    state: string;
    city: string;
    address?: string;
    postalCode?: string;
    source: "registry";
  };
};

/**
 * Resolves real company name and location for a 14-digit CNPJ from the local Federal Revenue base.
 * Returns null if the CNPJ is not found or the database handle does not expose raw queries (e.g. unit test stubs).
 */
export async function resolveCnpjAccountInfo(
  db: Partial<ReadDb>,
  cnpj: string,
): Promise<ResolvedCnpjAccountInfo | null> {
  if (typeof db.$queryRaw !== "function") return null;
  const digits = cnpj.replace(/\D/g, "");
  if (digits.length !== 14) return null;
  try {
    const rows = await cnpjEstablishmentsByCnpjs(db as ReadDb, [digits]);
    const row = rows[0];
    if (!row) return null;
    const tradeName = !isCnpjPlaceholderName(row.tradeName) ? row.tradeName?.trim() : "";
    const legalName = !isCnpjPlaceholderName(row.legalName) ? row.legalName?.trim() : "";
    const rawName = (tradeName || legalName || "").trim();
    if (!rawName) return null;
    const streetParts = [row.street?.trim(), row.number?.trim()].filter(Boolean).join(", ");
    const addressParts = [streetParts, row.district?.trim()].filter(Boolean).join(" - ");
    return {
      name: titleCaseRegistryName(rawName),
      legalName: legalName || null,
      domain: row.emailDomain?.trim() || null,
      location: {
        country: "BR",
        state: row.state,
        city: titleCaseRegistryName(row.cityName),
        ...(addressParts ? { address: addressParts } : {}),
        ...(row.postalCode ? { postalCode: row.postalCode } : {}),
        source: "registry",
      },
    };
  } catch {
    return null;
  }
}
