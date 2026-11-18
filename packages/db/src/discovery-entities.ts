import type { DiscoveryEntity, DiscoveryScrapeRun, DomainOwner, PrismaClient } from "./client.js";
import { Prisma } from "./generated/prisma/client.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type CacheDb = Pick<
  PrismaClient,
  "discoveryScrapeRun" | "discoveryEntity" | "domainOwner" | "discoveryMatchEvent"
>;

/** Finds the newest unexpired cached scrape run for a signal + canonical query hash. */
export async function findCachedScrapeRun(
  db: Pick<CacheDb, "discoveryScrapeRun">,
  signal: string,
  queryHash: string,
  now = new Date(),
): Promise<DiscoveryScrapeRun | null> {
  return db.discoveryScrapeRun.findFirst({
    where: { signal, queryHash, expiresAt: { gt: now } },
    orderBy: [{ createdAt: "desc" }],
  });
}

/** Stores normalized public company rows from a scrape run with TTL (default 24h). */
export async function saveScrapeRunCache(
  db: Pick<CacheDb, "discoveryScrapeRun">,
  input: {
    signal: string;
    actorId: string;
    queryHash: string;
    queryText: string;
    itemsJson: Prisma.InputJsonValue;
    itemCount: number;
    costMicros: number;
    fromBuild?: string | null;
    ttlHours?: number;
    now?: Date;
  },
): Promise<DiscoveryScrapeRun> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (input.ttlHours ?? 24) * HOUR_MS);
  return db.discoveryScrapeRun.create({
    data: {
      signal: input.signal,
      actorId: input.actorId,
      queryHash: input.queryHash,
      queryText: input.queryText,
      itemsJson: input.itemsJson,
      itemCount: input.itemCount,
      costMicros: input.costMicros,
      fromBuild: input.fromBuild ?? null,
      createdAt: now,
      expiresAt,
    },
  });
}

export async function purgeExpiredScrapeRuns(
  db: Pick<CacheDb, "discoveryScrapeRun">,
  now = new Date(),
): Promise<number> {
  const { count } = await db.discoveryScrapeRun.deleteMany({ where: { expiresAt: { lt: now } } });
  return count;
}

/** Looks up a cached resolved company entity if still within TTL. */
export async function findCachedDiscoveryEntity(
  db: Pick<CacheDb, "discoveryEntity">,
  keyType: string,
  keyValue: string,
  now = new Date(),
): Promise<DiscoveryEntity | null> {
  return db.discoveryEntity.findFirst({
    where: { keyType, keyValue, expiresAt: { gt: now } },
  });
}

/** Upserts a company-level entity cache entry (90d positive, 14d negative, 7d payload default). */
export async function upsertDiscoveryEntityCache(
  db: Pick<CacheDb, "discoveryEntity">,
  input: {
    keyType: string;
    keyValue: string;
    displayName?: string | null;
    domain?: string | null;
    cnpj?: string | null;
    matchMethod?: string | null;
    confidence?: number | null;
    matchedAt?: Date | null;
    payload: Prisma.InputJsonValue;
    ttlDays?: number;
    now?: Date;
  },
): Promise<DiscoveryEntity> {
  const now = input.now ?? new Date();
  const ttlDays = input.ttlDays ?? (input.cnpj ? 90 : input.matchMethod === "negative" ? 14 : 7);
  const expiresAt = new Date(now.getTime() + ttlDays * DAY_MS);
  return db.discoveryEntity.upsert({
    where: { keyType_keyValue: { keyType: input.keyType, keyValue: input.keyValue } },
    create: {
      keyType: input.keyType,
      keyValue: input.keyValue,
      displayName: input.displayName ?? null,
      domain: input.domain ?? null,
      cnpj: input.cnpj ?? null,
      matchMethod: input.matchMethod ?? null,
      confidence: input.confidence ?? null,
      matchedAt: input.matchedAt ?? null,
      payload: input.payload,
      expiresAt,
    },
    update: {
      displayName: input.displayName ?? null,
      domain: input.domain ?? null,
      cnpj: input.cnpj ?? null,
      matchMethod: input.matchMethod ?? null,
      confidence: input.confidence ?? null,
      matchedAt: input.matchedAt ?? null,
      payload: input.payload,
      expiresAt,
    },
  });
}

/** Finds an unexpired cached domain owner entry (RDAP, email_domain, site_footer, or negative). */
export async function findCachedDomainOwner(
  db: Pick<CacheDb, "domainOwner">,
  domain: string,
  now = new Date(),
): Promise<DomainOwner | null> {
  return db.domainOwner.findFirst({
    where: { domain: domain.toLowerCase(), expiresAt: { gt: now } },
  });
}

/** Upserts cached domain-to-CNPJ ownership attribution. */
export async function upsertDomainOwner(
  db: Pick<CacheDb, "domainOwner">,
  input: {
    domain: string;
    cnpj?: string | null;
    legalName?: string | null;
    source: string;
    rawStatus?: string | null;
    ttlDays?: number;
    now?: Date;
  },
): Promise<DomainOwner> {
  const now = input.now ?? new Date();
  const cleanDomain = input.domain.toLowerCase();
  const ttlDays = input.ttlDays ?? (input.cnpj ? 90 : 14);
  const expiresAt = new Date(now.getTime() + ttlDays * DAY_MS);
  return db.domainOwner.upsert({
    where: { domain: cleanDomain },
    create: {
      domain: cleanDomain,
      cnpj: input.cnpj ?? null,
      legalName: input.legalName ?? null,
      source: input.source,
      rawStatus: input.rawStatus ?? null,
      fetchedAt: now,
      expiresAt,
    },
    update: {
      cnpj: input.cnpj ?? null,
      legalName: input.legalName ?? null,
      source: input.source,
      rawStatus: input.rawStatus ?? null,
      fetchedAt: now,
      expiresAt,
    },
  });
}

export type DiscoveryMatchEventInput = {
  spaceId: string;
  roundId?: string | null;
  signal?: string | null;
  actorId?: string | null;
  entityName: string;
  domain?: string | null;
  domainOrigin?: "scraped" | "web_discovered" | "none" | null;
  cnpj?: string | null;
  layer?: "A" | "B" | "C" | "D" | "E" | "none" | null;
  method: string;
  confidence: number;
  tier: "high" | "medium" | "low" | "none";
  conflict?: boolean;
  passedFilter?: boolean;
  delivered?: boolean;
  leftReason?: string | null;
  fromCache?: boolean;
};

/** Writes a batch of discovery match outcome events for pilot telemetry and funnel accounting. */
export async function recordDiscoveryMatchEvents(
  db: Pick<CacheDb, "discoveryMatchEvent">,
  events: DiscoveryMatchEventInput[],
): Promise<number> {
  if (events.length === 0) return 0;
  const { count } = await db.discoveryMatchEvent.createMany({
    data: events.map((event) => ({
      spaceId: event.spaceId,
      roundId: event.roundId ?? null,
      signal: event.signal ?? null,
      actorId: event.actorId ?? null,
      entityName: event.entityName.slice(0, 200),
      domain: event.domain ?? null,
      domainOrigin: event.domainOrigin ?? null,
      cnpj: event.cnpj ?? null,
      layer: event.layer ?? null,
      method: event.method,
      confidence: event.confidence,
      tier: event.tier,
      conflict: event.conflict ?? false,
      passedFilter: event.passedFilter ?? false,
      delivered: event.delivered ?? false,
      leftReason: event.leftReason ?? null,
      fromCache: event.fromCache ?? false,
    })),
  });
  return count;
}

export type PilotMetricsSummary = {
  totalEvents: number;
  withDomain: number;
  withCnpj: number;
  highConfidence: number;
  mediumConfidence: number;
  lowConfidence: number;
  passedFilter: number;
  delivered: number;
  fromCache: number;
  conflicts: number;
  byLayer: Record<string, number>;
  byDomainOrigin: Record<string, number>;
  byLeftReason: Record<string, number>;
  bySignal: Record<
    string,
    {
      total: number;
      withDomain: number;
      withCnpj: number;
      high: number;
      medium: number;
      delivered: number;
    }
  >;
  providerCostMicros: number;
  providerCostBrlMicros: number;
  scrapeCostMicros: number;
};

type PilotMetricsDb = Pick<CacheDb, "discoveryMatchEvent"> & Pick<PrismaClient, "$queryRaw">;

/** Sum of recorded discovery provider cost in BRL micros since a given cutoff for one organization. */
export async function discoveryCostBrlMicrosSince(
  db: Pick<PrismaClient, "$queryRaw">,
  organizationId: string,
  since: Date,
): Promise<number> {
  const rows = await db.$queryRaw<{ brl: bigint | null; usd: bigint | null }[]>`
    SELECT
      COALESCE(SUM("costBrlMicros"), 0)::bigint AS "brl",
      COALESCE(SUM("costMicros"), 0)::bigint AS "usd"
    FROM "platform_provider_costs"
    WHERE "organizationId" = ${organizationId}
      AND "kind" = 'spent'
      AND "source" LIKE 'discovery:%'
      AND "createdAt" >= ${since}`;
  const row = rows[0];
  if (!row) return 0;
  return Number(row.brl ?? 0n) || Number(row.usd ?? 0n);
}

/** Aggregates pilot discovery funnel metrics, tier accuracy counters, and external provider spend. */
export async function summarizePilotMetrics(
  db: PilotMetricsDb,
  filter: { spaceId?: string; roundId?: string; signal?: string; since?: Date } = {},
): Promise<PilotMetricsSummary> {
  const rows = await db.discoveryMatchEvent.findMany({
    where: {
      ...(filter.spaceId ? { spaceId: filter.spaceId } : {}),
      ...(filter.roundId ? { roundId: filter.roundId } : {}),
      ...(filter.signal ? { signal: filter.signal } : {}),
      ...(filter.since ? { createdAt: { gte: filter.since } } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    take: 10_000,
  });

  const summary: PilotMetricsSummary = {
    totalEvents: rows.length,
    withDomain: 0,
    withCnpj: 0,
    highConfidence: 0,
    mediumConfidence: 0,
    lowConfidence: 0,
    passedFilter: 0,
    delivered: 0,
    fromCache: 0,
    conflicts: 0,
    byLayer: {},
    byDomainOrigin: {},
    byLeftReason: {},
    bySignal: {},
    providerCostMicros: 0,
    providerCostBrlMicros: 0,
    scrapeCostMicros: 0,
  };

  for (const row of rows) {
    if (row.domain) summary.withDomain += 1;
    if (row.cnpj) summary.withCnpj += 1;
    if (row.tier === "high") summary.highConfidence += 1;
    else if (row.tier === "medium") summary.mediumConfidence += 1;
    else summary.lowConfidence += 1;
    if (row.passedFilter) summary.passedFilter += 1;
    if (row.delivered) summary.delivered += 1;
    if (row.fromCache) summary.fromCache += 1;
    if (row.conflict) summary.conflicts += 1;

    const layer = row.layer ?? "none";
    summary.byLayer[layer] = (summary.byLayer[layer] ?? 0) + 1;

    const origin = row.domainOrigin ?? "none";
    summary.byDomainOrigin[origin] = (summary.byDomainOrigin[origin] ?? 0) + 1;

    if (row.leftReason) {
      summary.byLeftReason[row.leftReason] = (summary.byLeftReason[row.leftReason] ?? 0) + 1;
    }

    const sig = row.signal ?? "unknown";
    let bucket = summary.bySignal[sig];
    if (!bucket) {
      bucket = {
        total: 0,
        withDomain: 0,
        withCnpj: 0,
        high: 0,
        medium: 0,
        delivered: 0,
      };
      summary.bySignal[sig] = bucket;
    }
    bucket.total += 1;
    if (row.domain) bucket.withDomain += 1;
    if (row.cnpj) bucket.withCnpj += 1;
    if (row.tier === "high") bucket.high += 1;
    else if (row.tier === "medium") bucket.medium += 1;
    if (row.delivered) bucket.delivered += 1;
  }

  const since = filter.since ?? new Date(Date.now() - 30 * DAY_MS);
  const roundPrefix = filter.roundId ? `discovery:${filter.roundId}:%` : "discovery:%";
  const costRows = await db.$queryRaw<{ usd: bigint | null; brl: bigint | null }[]>`
    SELECT
      COALESCE(SUM("costMicros"), 0)::bigint AS "usd",
      COALESCE(SUM("costBrlMicros"), 0)::bigint AS "brl"
    FROM "platform_provider_costs"
    WHERE "kind" = 'spent' AND "source" LIKE ${roundPrefix} AND "createdAt" >= ${since}`;
  summary.providerCostMicros = Number(costRows[0]?.usd ?? 0n);
  summary.providerCostBrlMicros = Number(costRows[0]?.brl ?? 0n);

  const scrapeRows = await db.$queryRaw<{ sum: bigint | null }[]>`
    SELECT COALESCE(SUM("costMicros"), 0)::bigint AS "sum"
    FROM "discovery_scrape_runs"
    WHERE "createdAt" >= ${since}
      ${filter.signal ? Prisma.sql`AND "signal" = ${filter.signal}` : Prisma.empty}`;
  summary.scrapeCostMicros = Number(scrapeRows[0]?.sum ?? 0n);

  return summary;
}
