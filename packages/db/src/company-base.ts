import type { CnpjPartnerRow } from "./cnpj-partner-row.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { Prisma } from "./generated/prisma/client.js";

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

/** Common Brazilian and global webmail hosts excluded when prioritizing or deriving corporate domains. */
export const FREE_EMAIL_DOMAINS = [
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.br",
  "outlook.com",
  "outlook.com.br",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "ymail.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "ig.com.br",
  "icloud.com",
  "me.com",
  "mac.com",
  "globo.com",
  "globomail.com",
  "r7.com",
  "oi.com.br",
  "zipmail.com.br",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "zoho.com",
  "gmx.com",
  "yandex.com",
  "ibest.com.br",
  "superig.com.br",
  "pop.com.br",
  "folha.com.br",
] as const;

const ENRICHMENT_PRIORITY = {
  ON_DEMAND: 1,
  HIGH: 5,
  TRADE_NAME: 10,
  DEFAULT: 20,
  MEI: 50,
} as const;

const MAX_ENQUEUE_SEGMENTS_PER_RECONCILE = 20;

const PRIORITY_EXPR = Prisma.sql`CASE
  WHEN COALESCE(c."mei", false) = true THEN ${ENRICHMENT_PRIORITY.MEI}::integer
  WHEN c."size" IN ('03', '05')
    OR (e."emailDomain" IS NOT NULL AND lower(e."emailDomain") <> ALL(${[...FREE_EMAIL_DOMAINS]}::text[]))
    THEN ${ENRICHMENT_PRIORITY.HIGH}::integer
  WHEN NULLIF(btrim(COALESCE(e."tradeName", '')), '') IS NOT NULL THEN ${ENRICHMENT_PRIORITY.TRADE_NAME}::integer
  ELSE ${ENRICHMENT_PRIORITY.DEFAULT}::integer
END`;

/**
 * Queues every active head office of the segment's CNAEs that is not already in the table.
 * Priority tiers (lower runs first):
 * - 5: non-MEI with EPP/Demais size or a corporate (non-freemail) Receita email domain
 * - 10: non-MEI with a trade name
 * - 20: remaining non-MEI
 * - 50: MEI
 */
export async function enqueueEnrichmentSegment(db: Db, segmentId: string): Promise<number> {
  const result = await db.$executeRaw`
    INSERT INTO "company_enrichments" ("cnpj", "root", "segment", "priority", "status", "updatedAt")
    SELECT e."cnpj", e."root", s."id", ${PRIORITY_EXPR}, 'pending', now()
    FROM "enrichment_segments" s
    JOIN "cnpj_establishments" e ON e."headOffice" = true AND e."mainCnae" = ANY(s."cnaes")
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE s."id" = ${segmentId} AND s."enabled" = true
    ON CONFLICT ("cnpj") DO NOTHING`;
  return Number(result);
}

export type EnqueueMissingCursor = { openedAt?: string; cnpj: string };

/**
 * Queues active non-MEI head offices that are not in the table yet, whatever their CNAE, one keyset page at a
 * time. Without `openedSince` it walks the whole base in CNPJ order (first full pass); with it, it walks only
 * establishments opened on or after that date, in `(openedAt, cnpj)` order, so the monthly top-up stays cheap.
 * Existing rows are never touched. Returns the page's last cursor, or null when the walk is over.
 */
export async function enqueueMissingEnrichments(
  db: Db,
  options: { after?: EnqueueMissingCursor; limit: number; openedSince?: string },
): Promise<{ scanned: number; queued: number; next: EnqueueMissingCursor | null }> {
  const { after, limit, openedSince } = options;
  const page = openedSince
    ? Prisma.sql`
        SELECT s."cnpj", s."openedAt"
        FROM "cnpj_establishments" s
        WHERE s."headOffice" = true AND s."openedAt" >= ${openedSince}
          AND (s."openedAt", s."cnpj") > (${after?.openedAt ?? openedSince}, ${after?.cnpj ?? ""})
        ORDER BY s."openedAt" ASC, s."cnpj" ASC
        LIMIT ${limit}`
    : Prisma.sql`
        SELECT s."cnpj", s."openedAt"
        FROM "cnpj_establishments" s
        WHERE s."headOffice" = true AND s."cnpj" > ${after?.cnpj ?? ""}
        ORDER BY s."cnpj" ASC
        LIMIT ${limit}`;
  const lastFirst = openedSince
    ? Prisma.sql`ORDER BY "openedAt" DESC, "cnpj" DESC`
    : Prisma.sql`ORDER BY "cnpj" DESC`;
  const rows = await db.$queryRaw<
    { scanned: bigint; queued: bigint; lastCnpj: string | null; lastOpenedAt: string | null }[]
  >`
    WITH page AS (${page}),
    ins AS (
      INSERT INTO "company_enrichments" ("cnpj", "root", "segment", "priority", "status", "updatedAt")
      SELECT e."cnpj", e."root", 'all', ${PRIORITY_EXPR}, 'pending', now()
      FROM page
      JOIN "cnpj_establishments" e ON e."cnpj" = page."cnpj"
      LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
      WHERE COALESCE(c."mei", false) = false
      ON CONFLICT ("cnpj") DO NOTHING
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM page) AS "scanned",
      (SELECT count(*) FROM ins) AS "queued",
      (SELECT "cnpj" FROM page ${lastFirst} LIMIT 1) AS "lastCnpj",
      (SELECT "openedAt" FROM page ${lastFirst} LIMIT 1) AS "lastOpenedAt"`;
  const row = rows[0];
  const scanned = Number(row?.scanned ?? 0);
  const queued = Number(row?.queued ?? 0);
  if (!row || scanned < limit || !row.lastCnpj) return { scanned, queued, next: null };
  return {
    scanned,
    queued,
    next: openedSince
      ? { openedAt: row.lastOpenedAt ?? openedSince, cnpj: row.lastCnpj }
      : { cnpj: row.lastCnpj },
  };
}

/**
 * Re-scores pending queue rows (excluding priority-1 on-demand rows) so higher-likelihood companies
 * (EPP/Demais, corporate Receita email domains, and companies with trade names) run first.
 */
export async function reprioritizePendingEnrichments(db: Db): Promise<number> {
  const result = await db.$executeRaw`
    UPDATE "company_enrichments" q
    SET "priority" = ${PRIORITY_EXPR}, "updatedAt" = now()
    FROM "cnpj_establishments" e
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    WHERE q."cnpj" = e."cnpj"
      AND q."status" = 'pending'
      AND q."priority" > ${ENRICHMENT_PRIORITY.ON_DEMAND}
      AND q."priority" IS DISTINCT FROM (${PRIORITY_EXPR})`;
  return Number(result);
}

/**
 * Clears low-confidence fallback websites (e.g. legacy 0.45 SearXNG blind fallback) without touching
 * valid Instagram, LinkedIn, or Facebook links on the same row.
 */
export async function cleanLowConfidenceEnrichmentWebsites(
  db: Db,
  options: { maxConfidence?: number; dryRun?: boolean } = {},
): Promise<{ matched: number; cleaned: number }> {
  const maxConfidence = options.maxConfidence ?? 0.45;
  const rows = await db.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "company_enrichments"
    WHERE "website" IS NOT NULL
      AND "websiteConfidence" IS NOT NULL
      AND "websiteConfidence" <= ${maxConfidence}`;
  const matched = Number(rows[0]?.count ?? 0);
  if (options.dryRun || matched === 0) {
    return { matched, cleaned: 0 };
  }
  const updated = await db.$executeRaw`
    UPDATE "company_enrichments"
    SET "website" = NULL,
        "websiteSource" = NULL,
        "websiteConfidence" = NULL,
        "updatedAt" = now()
    WHERE "website" IS NOT NULL
      AND "websiteConfidence" IS NOT NULL
      AND "websiteConfidence" <= ${maxConfidence}`;
  return { matched, cleaned: Number(updated) };
}

type TransactionalDb = Db & {
  $transaction: <T>(
    fn: (tx: Db) => Promise<T>,
    options?: { timeout?: number; maxWait?: number },
  ) => Promise<T>;
};

const DAY_MS = 86_400_000;
const SEGMENT_RELEASE_LOCK_KEY = "enrichment-segments-release";

/**
 * Coordinates weekly enrichment segment release and enqueuing across worker instances:
 * 1. Under a transaction-scoped Postgres advisory lock, if no segment was enabled in the last
 *    `releaseIntervalDays` (default 7), enables the next disabled segment by position.
 * 2. Enqueues any enabled segment whose `enqueuedAt` is still NULL, claiming it inside a transaction with SKIP LOCKED.
 */
export async function reconcileEnrichmentSegments(
  db: TransactionalDb,
  options: { now?: Date; releaseIntervalDays?: number } = {},
): Promise<{
  enabledSegment: string | null;
  enqueuedSegments: Array<{ id: string; queued: number }>;
}> {
  const now = options.now ?? new Date();
  const intervalDays = options.releaseIntervalDays ?? 7;
  const cutoff = new Date(now.getTime() - intervalDays * DAY_MS);

  const enabledSegment = await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${SEGMENT_RELEASE_LOCK_KEY}, 0))::text AS "lock"`;
      const recent = await tx.$queryRaw<{ id: string }[]>`
        SELECT s."id"
        FROM "enrichment_segments" s
        WHERE s."enabled" = true
          AND s."enabledAt" IS NOT NULL
          AND s."enabledAt" > ${cutoff}
        LIMIT 1`;
      if (recent.length > 0) return null;
      const released = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "enrichment_segments"
        SET "enabled" = true, "enabledAt" = ${now}
        WHERE "id" = (
          SELECT s."id"
          FROM "enrichment_segments" s
          WHERE s."enabled" = false
          ORDER BY s."position" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        RETURNING "id"`;
      return released[0]?.id ?? null;
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  const enqueuedSegments: Array<{ id: string; queued: number }> = [];

  // Claim and enqueue one pending enabled segment at a time so concurrent workers never double-enqueue.
  for (let i = 0; i < MAX_ENQUEUE_SEGMENTS_PER_RECONCILE; i += 1) {
    const step = await db.$transaction(
      async (tx) => {
        const due = await tx.$queryRaw<{ id: string }[]>`
          SELECT s."id"
          FROM "enrichment_segments" s
          WHERE s."enabled" = true AND s."enqueuedAt" IS NULL
          ORDER BY s."position" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        const segmentId = due[0]?.id;
        if (!segmentId) return null;
        const queued = await enqueueEnrichmentSegment(tx, segmentId);
        await tx.$executeRaw`
          UPDATE "enrichment_segments"
          SET "enqueuedAt" = ${now}, "enabledAt" = COALESCE("enabledAt", ${now})
          WHERE "id" = ${segmentId}`;
        return { id: segmentId, queued };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    if (!step) break;
    enqueuedSegments.push(step);
  }

  return { enabledSegment, enqueuedSegments };
}

/** Most on-demand lookups waiting at once; past it, new requests wait so one workspace cannot crowd out the rest. */
export const ENRICHMENT_ON_DEMAND_BACKLOG_MAX = 2000;

/** How many on-demand lookups are waiting or running right now. */
export async function onDemandEnrichmentBacklog(db: Db): Promise<number> {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS "count" FROM "company_enrichments"
    WHERE "priority" = ${ENRICHMENT_PRIORITY.ON_DEMAND} AND "status" IN ('pending', 'running')`;
  return Number(rows[0]?.count ?? 0);
}

/**
 * Puts the given establishments at the front of the site/social enrichment queue. One looked up in the last
 * 7 days, or being looked up now, is left alone. Returns how many were queued.
 */
export async function enqueueEnrichmentCnpjs(db: Db, cnpjs: readonly string[]): Promise<number> {
  if (cnpjs.length === 0) return 0;
  const result = await db.$executeRaw`
    INSERT INTO "company_enrichments" ("cnpj", "root", "segment", "priority", "status", "updatedAt")
    SELECT e."cnpj", e."root", 'descoberta', ${ENRICHMENT_PRIORITY.ON_DEMAND}, 'pending', now()
    FROM "cnpj_establishments" e
    WHERE e."cnpj" = ANY(${[...cnpjs]}::text[])
    ON CONFLICT ("cnpj") DO UPDATE SET
      "priority" = ${ENRICHMENT_PRIORITY.ON_DEMAND}, "status" = 'pending', "nextCheckAt" = NULL, "updatedAt" = now()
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
  emailDomain: string | null;
  cityName: string | null;
  state: string;
};

export async function takeEnrichmentBatch(db: Db, limit: number): Promise<EnrichmentJob[]> {
  return db.$queryRaw<EnrichmentJob[]>`
    WITH stale AS (
      SELECT e."cnpj", e."priority"
      FROM "company_enrichments" e
      WHERE e."status" = 'running'
        AND e."updatedAt" < now() - interval '15 minutes'
        AND (e."nextCheckAt" IS NULL OR e."nextCheckAt" <= now())
      ORDER BY e."updatedAt" ASC, e."cnpj" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ),
    pending AS (
      SELECT e."cnpj", e."priority"
      FROM "company_enrichments" e
      WHERE e."status" = 'pending'
        AND (e."nextCheckAt" IS NULL OR e."nextCheckAt" <= now())
      ORDER BY e."priority" ASC, e."cnpj" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ),
    next AS (
      SELECT c."cnpj"
      FROM (
        SELECT "cnpj", "priority" FROM stale
        UNION ALL
        SELECT "cnpj", "priority" FROM pending
      ) c
      ORDER BY c."priority" ASC, c."cnpj" ASC
      LIMIT ${limit}
    ),
    upd AS (
      UPDATE "company_enrichments" q
      SET "status" = 'running', "updatedAt" = now()
      FROM next
      WHERE q."cnpj" = next."cnpj"
      RETURNING q."cnpj", q."root", q."segment"
    )
    SELECT upd."cnpj", upd."root", upd."segment", c."legalName", est."tradeName",
      est."emailDomain", ci."name" AS "cityName", est."state"
    FROM upd
    JOIN "cnpj_establishments" est ON est."cnpj" = upd."cnpj"
    LEFT JOIN "cnpj_companies" c ON c."root" = est."root"
    LEFT JOIN "cnpj_cities" ci ON ci."code" = est."cityCode"`;
}

export type WebsiteSocialsRow = {
  cnpj: string;
  root: string;
  segment: string;
  website: string;
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
};

/** Keyset page of enriched companies that already have a website but are still missing one or more social links. */
export async function listEnrichmentsMissingSocials(
  db: Db,
  options: { afterCnpj?: string; limit: number },
): Promise<WebsiteSocialsRow[]> {
  const after = options.afterCnpj ?? "";
  return db.$queryRaw<WebsiteSocialsRow[]>`
    SELECT "cnpj", "root", "segment", "website", "instagram", "facebook", "linkedin"
    FROM "company_enrichments"
    WHERE "cnpj" > ${after}
      AND "website" IS NOT NULL
      AND ("instagram" IS NULL OR "facebook" IS NULL OR "linkedin" IS NULL)
    ORDER BY "cnpj" ASC
    LIMIT ${options.limit}`;
}

export type EmailDomainCandidate = {
  cnpj: string;
  root: string;
  tradeName: string | null;
  legalName: string | null;
  emailDomain: string;
  headOffice: boolean;
  alreadyHasWebsite: boolean;
  alreadyHasInstagram: boolean;
};

/**
 * Walks active establishments with a corporate Receita emailDomain in index order
 * (`cnpj_establishments_emailDomain_root_idx`), grouping naturally by domain so shared
 * domains can be skipped and live company homepages fetched once per domain.
 */
export async function listEstablishmentsByEmailDomain(
  db: Db,
  options: { afterDomain?: string; afterRoot?: string; limit: number },
): Promise<EmailDomainCandidate[]> {
  const afterDomain = options.afterDomain ?? "";
  const afterRoot = options.afterRoot ?? "";
  return db.$queryRaw<EmailDomainCandidate[]>`
    WITH page AS (
      SELECT est."cnpj", est."root", est."tradeName", est."emailDomain", est."headOffice"
      FROM "cnpj_establishments" est
      WHERE est."emailDomain" IS NOT NULL
        AND est."emailDomain" <> ALL(${FREE_EMAIL_DOMAINS}::text[])
        AND (est."emailDomain", est."root") > (${afterDomain}, ${afterRoot})
      ORDER BY est."emailDomain" ASC, est."root" ASC
      LIMIT ${options.limit}
    )
    SELECT page."cnpj", page."root", page."tradeName", c."legalName",
      page."emailDomain", page."headOffice",
      (enr."website" IS NOT NULL) AS "alreadyHasWebsite",
      (enr."instagram" IS NOT NULL) AS "alreadyHasInstagram"
    FROM page
    LEFT JOIN "cnpj_companies" c ON c."root" = page."root"
    LEFT JOIN "company_enrichments" enr ON enr."cnpj" = page."cnpj"
    ORDER BY page."emailDomain" ASC, page."root" ASC, page."headOffice" DESC, page."cnpj" ASC`;
}

/**
 * Inserts or fills missing digital-presence fields without ever overwriting existing non-null values
 * and without writing empty rows (keeps disk usage bounded when sweeping millions of establishments).
 */
export async function upsertDiscoveredEnrichment(
  db: Db,
  row: {
    cnpj: string;
    root: string;
    segment: string;
    website?: EnrichmentField;
    instagram?: EnrichmentField;
    facebook?: EnrichmentField;
    linkedin?: EnrichmentField;
    nextCheckAt?: Date | null;
  },
) {
  const website = row.website ?? { value: null, source: null, confidence: null };
  const instagram = row.instagram ?? { value: null, source: null, confidence: null };
  const facebook = row.facebook ?? { value: null, source: null, confidence: null };
  const linkedin = row.linkedin ?? { value: null, source: null, confidence: null };
  if (!website.value && !instagram.value && !facebook.value && !linkedin.value) {
    return 0;
  }
  return db.$executeRaw`
    INSERT INTO "company_enrichments" (
      "cnpj", "root", "segment", "priority", "status",
      "website", "websiteSource", "websiteConfidence",
      "instagram", "instagramSource", "instagramConfidence",
      "facebook", "facebookSource", "facebookConfidence",
      "linkedin", "linkedinSource", "linkedinConfidence",
      "checkedAt", "nextCheckAt", "updatedAt"
    )
    VALUES (
      ${row.cnpj}, ${row.root}, ${row.segment}, ${ENRICHMENT_PRIORITY.DEFAULT}, 'done',
      ${website.value}, ${website.source}, ${website.confidence},
      ${instagram.value}, ${instagram.source}, ${instagram.confidence},
      ${facebook.value}, ${facebook.source}, ${facebook.confidence},
      ${linkedin.value}, ${linkedin.source}, ${linkedin.confidence},
      now(), ${row.nextCheckAt ?? null}, now()
    )
    ON CONFLICT ("cnpj") DO UPDATE SET
      "status" = CASE
        WHEN "company_enrichments"."status" = 'pending' THEN 'done'
        ELSE "company_enrichments"."status"
      END,
      "website" = COALESCE("company_enrichments"."website", EXCLUDED."website"),
      "websiteSource" = CASE
        WHEN "company_enrichments"."website" IS NULL THEN EXCLUDED."websiteSource"
        ELSE "company_enrichments"."websiteSource"
      END,
      "websiteConfidence" = CASE
        WHEN "company_enrichments"."website" IS NULL THEN EXCLUDED."websiteConfidence"
        ELSE "company_enrichments"."websiteConfidence"
      END,
      "instagram" = COALESCE("company_enrichments"."instagram", EXCLUDED."instagram"),
      "instagramSource" = CASE
        WHEN "company_enrichments"."instagram" IS NULL THEN EXCLUDED."instagramSource"
        ELSE "company_enrichments"."instagramSource"
      END,
      "instagramConfidence" = CASE
        WHEN "company_enrichments"."instagram" IS NULL THEN EXCLUDED."instagramConfidence"
        ELSE "company_enrichments"."instagramConfidence"
      END,
      "facebook" = COALESCE("company_enrichments"."facebook", EXCLUDED."facebook"),
      "facebookSource" = CASE
        WHEN "company_enrichments"."facebook" IS NULL THEN EXCLUDED."facebookSource"
        ELSE "company_enrichments"."facebookSource"
      END,
      "facebookConfidence" = CASE
        WHEN "company_enrichments"."facebook" IS NULL THEN EXCLUDED."facebookConfidence"
        ELSE "company_enrichments"."facebookConfidence"
      END,
      "linkedin" = COALESCE("company_enrichments"."linkedin", EXCLUDED."linkedin"),
      "linkedinSource" = CASE
        WHEN "company_enrichments"."linkedin" IS NULL THEN EXCLUDED."linkedinSource"
        ELSE "company_enrichments"."linkedinSource"
      END,
      "linkedinConfidence" = CASE
        WHEN "company_enrichments"."linkedin" IS NULL THEN EXCLUDED."linkedinConfidence"
        ELSE "company_enrichments"."linkedinConfidence"
      END,
      "checkedAt" = COALESCE("company_enrichments"."checkedAt", now()),
      "updatedAt" = now()`;
}

export type CompanyWebSignalInput = {
  cnpj: string;
  domain: string;
  trafficBand: string;
  trafficRank?: number | null;
  techs?: readonly string[];
};

/**
 * Batch-upserts website audience ranking bands and detected technologies into `company_web_signals`.
 * Existing non-empty `techs` are preserved when a rank-only pass supplies an empty array.
 */
export async function upsertCompanyWebSignals(
  db: Db,
  rows: readonly CompanyWebSignalInput[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const cnpjs = rows.map((r) => r.cnpj);
  const domains = rows.map((r) => r.domain);
  const bands = rows.map((r) => r.trafficBand);
  const ranks = rows.map((r) => r.trafficRank ?? null);
  const techsJoined = rows.map((r) => (r.techs && r.techs.length > 0 ? r.techs.join(",") : ""));
  const result = await db.$executeRaw`
    INSERT INTO "company_web_signals" (
      "cnpj", "domain", "trafficBand", "trafficRank", "techs", "analyzedAt", "updatedAt"
    )
    SELECT
      t."cnpj",
      t."domain",
      t."trafficBand",
      t."trafficRank",
      CASE WHEN t."techsRaw" = '' THEN ARRAY[]::TEXT[] ELSE string_to_array(t."techsRaw", ',') END,
      now(),
      now()
    FROM unnest(
      ${cnpjs}::text[],
      ${domains}::text[],
      ${bands}::text[],
      ${ranks}::int4[],
      ${techsJoined}::text[]
    ) AS t("cnpj", "domain", "trafficBand", "trafficRank", "techsRaw")
    ON CONFLICT ("cnpj") DO UPDATE SET
      "domain" = EXCLUDED."domain",
      "trafficBand" = EXCLUDED."trafficBand",
      "trafficRank" = EXCLUDED."trafficRank",
      "techs" = CASE
        WHEN cardinality(EXCLUDED."techs") > 0 THEN EXCLUDED."techs"
        ELSE "company_web_signals"."techs"
      END,
      "analyzedAt" = now(),
      "updatedAt" = now()`;
  return Number(result);
}
