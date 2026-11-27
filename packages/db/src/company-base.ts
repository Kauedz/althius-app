import type { CnpjPartnerRow } from "./cnpj-partner-row.js";
import type { PrismaClient } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "$executeRaw" | "$queryRaw">;

const column = <T, K extends keyof T>(rows: T[], key: K) => rows.map((row) => row[key]);

export async function upsertCnpjLegalNatures(db: Db, rows: { root: string; code: string }[]) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_legal_natures" ("root", "code", "updatedAt")
    SELECT t."root", t."code", now()
    FROM unnest(${column(rows, "root")}::text[], ${column(rows, "code")}::text[]) AS t("root", "code")
    ON CONFLICT ("root") DO UPDATE SET "code" = EXCLUDED."code", "updatedAt" = now()`;
}

export async function upsertCnpjNatureCodes(db: Db, rows: { code: string; description: string }[]) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_nature_codes" ("code", "description")
    SELECT * FROM unnest(${column(rows, "code")}::text[], ${column(rows, "description")}::text[])
    ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description"`;
}

export async function upsertCnpjPartnerQualifications(
  db: Db,
  rows: { code: string; description: string }[],
) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_partner_qualifications" ("code", "description")
    SELECT * FROM unnest(${column(rows, "code")}::text[], ${column(rows, "description")}::text[])
    ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description"`;
}

/** Batch size for DELETE clears. TRUNCATE is not used: althius_app is not the table owner. */
const CLEAR_BATCH = 20_000;

/** Empties the partners table in batches (althius_app may not TRUNCATE a table it does not own). */
export async function truncateCnpjPartners(db: Db) {
  for (;;) {
    const deleted = await db.$executeRaw`
      DELETE FROM "cnpj_partners"
      WHERE "id" IN (SELECT "id" FROM "cnpj_partners" LIMIT ${CLEAR_BATCH})`;
    if (!deleted) break;
  }
}

/** True when partners are loaded but some were read before the CPF and age band were kept, so they need reloading. */
export async function partnersNeedDetails(db: Db): Promise<boolean> {
  // The oldest row tells: a reload truncates first, and every row read since carries an age band.
  const rows = await db.$queryRaw<{ ageBand: string | null }[]>`
    SELECT "ageBand" FROM "cnpj_partners" ORDER BY "id" LIMIT 1`;
  return rows.length > 0 && rows[0]!.ageBand === null;
}

/** Inserts partners. Call `truncateCnpjPartners` first when reloading the whole file. */
export async function insertCnpjPartners(db: Db, rows: CnpjPartnerRow[]) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_partners" (
      "root", "kind", "name", "nameKey", "qualification", "country", "foreign", "enteredAt",
      "document", "ageBand"
    )
    SELECT * FROM unnest(
      ${column(rows, "root")}::text[], ${column(rows, "kind")}::text[], ${column(rows, "name")}::text[],
      ${column(rows, "nameKey")}::text[], ${column(rows, "qualification")}::text[],
      ${column(rows, "country")}::text[], ${column(rows, "foreign")}::bool[], ${column(rows, "enteredAt")}::text[],
      ${column(rows, "document")}::text[], ${column(rows, "ageBand")}::text[]
    )`;
}

/** The per-file Socios progress saved on an open extras import, or null when none was saved. */
export async function readPartnerProgress(
  db: Db,
  importId: string,
): Promise<Record<string, { rows: number; done: boolean }> | null> {
  const rows = await db.$queryRaw<{ notes: string | null }[]>`
    SELECT "notes" FROM "public_dataset_imports" WHERE "id" = ${importId}`;
  const notes = rows[0]?.notes;
  if (!notes) return null;
  try {
    const parsed = JSON.parse(notes) as {
      partners?: Record<string, { rows: number; done: boolean }>;
    };
    return parsed.partners ?? null;
  } catch {
    return null;
  }
}

/**
 * Stores a batch of partners and the progress it brings in one transaction, so a run that stops
 * resumes exactly after the last stored batch.
 */
export async function insertCnpjPartnersWithProgress(
  db: PrismaClient,
  importId: string,
  rows: CnpjPartnerRow[],
  progress: Record<string, { rows: number; done: boolean }>,
) {
  const notes = JSON.stringify({ partners: progress });
  // A batch under a busy database takes longer than Prisma's 5 s default; rolled back whole when it fails, so the
  // retry resumes from the last saved row without duplicates.
  await db.$transaction(
    async (tx) => {
      await insertCnpjPartners(tx, rows);
      await tx.$executeRaw`
        UPDATE "public_dataset_imports" SET "notes" = ${notes} WHERE "id" = ${importId}`;
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

export async function truncatePgfnDebts(db: Db) {
  for (;;) {
    const deleted = await db.$executeRaw`
      DELETE FROM "pgfn_debts"
      WHERE "cnpj" IN (SELECT "cnpj" FROM "pgfn_debts" LIMIT ${CLEAR_BATCH})`;
    if (!deleted) break;
  }
}

export type PgfnDebtDelta = {
  cnpj: string;
  root: string;
  fgts: number;
  previdenciaria: number;
  naoPrevidenciaria: number;
  period: string;
};

/**
 * One row per CNPJ: a CNPJ with several inscriptions in the same batch is summed first, since one INSERT … ON CONFLICT
 * cannot update the same row twice.
 */
export function sumPgfnDeltasByCnpj(rows: readonly PgfnDebtDelta[]): PgfnDebtDelta[] {
  const byCnpj = new Map<string, PgfnDebtDelta>();
  for (const row of rows) {
    const known = byCnpj.get(row.cnpj);
    if (!known) {
      byCnpj.set(row.cnpj, { ...row });
      continue;
    }
    known.fgts += row.fgts;
    known.previdenciaria += row.previdenciaria;
    known.naoPrevidenciaria += row.naoPrevidenciaria;
    if (row.period > known.period) known.period = row.period;
  }
  return [...byCnpj.values()];
}

/** Adds inscription amounts onto the CNPJ total. A later period replaces an older one when `replacePeriod` is set. */
export async function addPgfnDebts(db: Db, input: PgfnDebtDelta[], replacePeriod?: string) {
  const rows = sumPgfnDeltasByCnpj(input);
  if (rows.length === 0) return 0;
  if (replacePeriod) {
    await db.$executeRaw`DELETE FROM "pgfn_debts" WHERE "period" <> ${replacePeriod}`;
  }
  return db.$executeRaw`
    INSERT INTO "pgfn_debts" (
      "cnpj", "root", "total", "fgts", "previdenciaria", "naoPrevidenciaria", "period", "updatedAt"
    )
    SELECT t."cnpj", t."root",
      t."fgts" + t."previdenciaria" + t."naoPrevidenciaria",
      t."fgts", t."previdenciaria", t."naoPrevidenciaria", t."period", now()
    FROM unnest(
      ${column(rows, "cnpj")}::text[], ${column(rows, "root")}::text[],
      ${column(rows, "fgts")}::float8[], ${column(rows, "previdenciaria")}::float8[],
      ${column(rows, "naoPrevidenciaria")}::float8[], ${column(rows, "period")}::text[]
    ) AS t("cnpj", "root", "fgts", "previdenciaria", "naoPrevidenciaria", "period")
    ON CONFLICT ("cnpj") DO UPDATE SET
      "fgts" = "pgfn_debts"."fgts" + EXCLUDED."fgts",
      "previdenciaria" = "pgfn_debts"."previdenciaria" + EXCLUDED."previdenciaria",
      "naoPrevidenciaria" = "pgfn_debts"."naoPrevidenciaria" + EXCLUDED."naoPrevidenciaria",
      "total" = "pgfn_debts"."total" + EXCLUDED."fgts" + EXCLUDED."previdenciaria" + EXCLUDED."naoPrevidenciaria",
      "period" = EXCLUDED."period",
      "updatedAt" = now()`;
}

export async function upsertSimplesAnnexPrefixes(
  db: Db,
  rows: { prefix: string; annex: number }[],
) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "simples_annex_prefixes" ("prefix", "annex")
    SELECT * FROM unnest(${column(rows, "prefix")}::text[], ${column(rows, "annex")}::int[])
    ON CONFLICT ("prefix") DO UPDATE SET "annex" = EXCLUDED."annex"`;
}

export async function upsertCnpjCityGeo(
  db: Db,
  rows: { code: string; state: string; ibgeCode: string | null; lat: number; lng: number }[],
) {
  if (rows.length === 0) return 0;
  return db.$executeRaw`
    INSERT INTO "cnpj_city_geo" ("code", "state", "ibgeCode", "lat", "lng")
    SELECT * FROM unnest(
      ${column(rows, "code")}::text[], ${column(rows, "state")}::text[],
      ${column(rows, "ibgeCode")}::text[], ${column(rows, "lat")}::float8[], ${column(rows, "lng")}::float8[]
    )
    ON CONFLICT ("code") DO UPDATE SET
      "state" = EXCLUDED."state", "ibgeCode" = EXCLUDED."ibgeCode",
      "lat" = EXCLUDED."lat", "lng" = EXCLUDED."lng"`;
}

export async function startPublicDatasetImport(
  db: Db,
  dataset: string,
  period: string,
): Promise<string> {
  const id = `${dataset}_${Date.now().toString(36)}`;
  await db.$executeRaw`
    INSERT INTO "public_dataset_imports" ("id", "dataset", "period")
    VALUES (${id}, ${dataset}, ${period})`;
  return id;
}

export async function finishPublicDatasetImport(db: Db, id: string, rows: number, notes?: string) {
  await db.$executeRaw`
    UPDATE "public_dataset_imports"
    SET "finishedAt" = now(), "rows" = ${rows}, "notes" = ${notes ?? null}
    WHERE "id" = ${id}`;
}

export type EnrichmentField = {
  value: string | null;
  source: string | null;
  confidence: number | null;
};

export async function saveCompanyEnrichment(
  db: Db,
  row: {
    cnpj: string;
    root: string;
    segment: string;
    status: string;
    website?: EnrichmentField;
    instagram?: EnrichmentField;
    facebook?: EnrichmentField;
    linkedin?: EnrichmentField;
    lastError?: string | null;
    nextCheckAt?: Date | null;
  },
) {
  const website = row.website ?? { value: null, source: null, confidence: null };
  const instagram = row.instagram ?? { value: null, source: null, confidence: null };
  const facebook = row.facebook ?? { value: null, source: null, confidence: null };
  const linkedin = row.linkedin ?? { value: null, source: null, confidence: null };
  return db.$executeRaw`
    UPDATE "company_enrichments" SET
      "status" = ${row.status},
      "website" = COALESCE(${website.value}, "website"),
      "websiteSource" = COALESCE(${website.source}, "websiteSource"),
      "websiteConfidence" = COALESCE(${website.confidence}, "websiteConfidence"),
      "instagram" = COALESCE(${instagram.value}, "instagram"),
      "instagramSource" = COALESCE(${instagram.source}, "instagramSource"),
      "instagramConfidence" = COALESCE(${instagram.confidence}, "instagramConfidence"),
      "facebook" = COALESCE(${facebook.value}, "facebook"),
      "facebookSource" = COALESCE(${facebook.source}, "facebookSource"),
      "facebookConfidence" = COALESCE(${facebook.confidence}, "facebookConfidence"),
      "linkedin" = COALESCE(${linkedin.value}, "linkedin"),
      "linkedinSource" = COALESCE(${linkedin.source}, "linkedinSource"),
      "linkedinConfidence" = COALESCE(${linkedin.confidence}, "linkedinConfidence"),
      "checkedAt" = now(),
      "nextCheckAt" = ${row.nextCheckAt ?? null},
      "lastError" = ${row.lastError ?? null},
      "updatedAt" = now()
    WHERE "cnpj" = ${row.cnpj}`;
}

/**
 * Queues every active head office of the segment's CNAEs that is not already in the table.
 * Non-MEI companies get a lower priority number so they run first.
 */
export async function enqueueEnrichmentSegment(db: Db, segmentId: string): Promise<number> {
  const result = await db.$executeRaw`
    INSERT INTO "company_enrichments" ("cnpj", "root", "segment", "priority", "status", "updatedAt")
    SELECT e."cnpj", e."root", s."id",
      CASE WHEN COALESCE(c."mei", false) = false THEN 10 ELSE 50 END,
      'pending', now()
    FROM "enrichment_segments" s
    JOIN "cnpj_establishments" e ON e."headOffice" = true AND e."mainCnae" = ANY(s."cnaes")
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE s."id" = ${segmentId} AND s."enabled" = true
    ON CONFLICT ("cnpj") DO NOTHING`;
  return Number(result);
}

/**
 * Puts the given establishments at the front of the site/social enrichment queue. One looked up in the last
 * 7 days, or being looked up now, is left alone. Returns how many were queued.
 */
export async function enqueueEnrichmentCnpjs(db: Db, cnpjs: readonly string[]): Promise<number> {
  if (cnpjs.length === 0) return 0;
  const result = await db.$executeRaw`
    INSERT INTO "company_enrichments" ("cnpj", "root", "segment", "priority", "status", "updatedAt")
    SELECT e."cnpj", e."root", 'descoberta', 1, 'pending', now()
    FROM "cnpj_establishments" e
    WHERE e."cnpj" = ANY(${[...cnpjs]}::text[])
    ON CONFLICT ("cnpj") DO UPDATE SET
      "priority" = 1, "status" = 'pending', "nextCheckAt" = NULL, "updatedAt" = now()
    WHERE "company_enrichments"."status" NOT IN ('running', 'pending')
      AND ("company_enrichments"."checkedAt" IS NULL
        OR "company_enrichments"."checkedAt" < now() - interval '7 days')`;
  return Number(result);
}

export type EnrichmentJob = {
  cnpj: string;
  root: string;
  segment: string;
  legalName: string | null;
  tradeName: string | null;
  cityName: string | null;
  state: string;
};

export async function takeEnrichmentBatch(db: Db, limit: number): Promise<EnrichmentJob[]> {
  return db.$queryRaw<EnrichmentJob[]>`
    WITH next AS (
      SELECT e."cnpj"
      FROM "company_enrichments" e
      WHERE e."status" IN ('pending', 'running')
        AND (e."nextCheckAt" IS NULL OR e."nextCheckAt" <= now())
        AND (e."status" = 'pending' OR e."updatedAt" < now() - interval '15 minutes')
      ORDER BY e."priority" ASC, e."cnpj"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ),
    upd AS (
      UPDATE "company_enrichments" q
      SET "status" = 'running', "updatedAt" = now()
      FROM next
      WHERE q."cnpj" = next."cnpj"
      RETURNING q."cnpj", q."root", q."segment"
    )
    SELECT upd."cnpj", upd."root", upd."segment", c."legalName", est."tradeName",
      ci."name" AS "cityName", est."state"
    FROM upd
    JOIN "cnpj_establishments" est ON est."cnpj" = upd."cnpj"
    LEFT JOIN "cnpj_companies" c ON c."root" = est."root"
    LEFT JOIN "cnpj_cities" ci ON ci."code" = est."cityCode"`;
}
