import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./client.js";

const STALE_MS = 24 * 60 * 60 * 1000;
/** A run that has not heartbeated in this window is treated as stuck, so another can start. */
const RUNNING_WITHIN_MS = 30 * 60 * 1000;

export type MetaAdIndexAdvertiser = {
  pageKey: string;
  pageId?: string;
  pageName: string;
  pageUrl?: string;
  domains: string[];
  adLibraryUrl?: string;
  adCount: number;
  lastKeyword?: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

type Db = Pick<PrismaClient, "metaAdLibraryIndexRun" | "metaAdLibraryAdvertiser">;

export function metaAdIndexIsFresh(builtAt: Date | null | undefined, now = new Date()): boolean {
  if (!builtAt) return false;
  return now.getTime() - builtAt.getTime() < STALE_MS;
}

/** Latest finished successful run for a segment, if any. */
export async function latestSuccessfulMetaAdIndexRun(db: Db, segment: string, country = "BR") {
  return db.metaAdLibraryIndexRun.findFirst({
    where: {
      segment,
      country,
      status: { in: ["succeeded", "partial"] },
      finishedAt: { not: null },
    },
    orderBy: { finishedAt: "desc" },
  });
}

export async function metaAdIndexIsRunning(db: Db, withinMs = RUNNING_WITHIN_MS): Promise<boolean> {
  const since = new Date(Date.now() - withinMs);
  const row = await db.metaAdLibraryIndexRun.findFirst({
    where: { status: { in: ["running", "queued"] }, heartbeatAt: { gte: since } },
    select: { id: true },
  });
  return Boolean(row);
}

export async function requestMetaAdLibraryIndex(
  db: Db,
  input: { segment: string; country?: string; triggeredBy?: string },
): Promise<{ id: string }> {
  const row = await db.metaAdLibraryIndexRun.create({
    data: {
      id: randomUUID(),
      segment: input.segment,
      country: input.country ?? "BR",
      status: "queued",
      triggeredBy: input.triggeredBy ?? "manual",
    },
  });
  return { id: row.id };
}

export async function takeQueuedMetaAdIndexRun(db: Db, now = new Date()) {
  const queued = await db.metaAdLibraryIndexRun.findFirst({
    where: { status: "queued" },
    orderBy: { startedAt: "asc" },
  });
  if (!queued) return null;
  const { count } = await db.metaAdLibraryIndexRun.updateMany({
    where: { id: queued.id, status: "queued" },
    data: { status: "running", heartbeatAt: now, startedAt: now },
  });
  return count > 0
    ? { ...queued, status: "running" as const, heartbeatAt: now, startedAt: now }
    : null;
}

export async function startMetaAdIndexRun(
  db: Db,
  input: { segment: string; country?: string; keywords: string[]; triggeredBy?: string },
) {
  return db.metaAdLibraryIndexRun.create({
    data: {
      id: randomUUID(),
      segment: input.segment,
      country: input.country ?? "BR",
      status: "running",
      keywords: input.keywords,
      triggeredBy: input.triggeredBy ?? "schedule",
    },
  });
}

export async function heartbeatMetaAdIndexRun(
  db: Db,
  id: string,
  data: {
    adsSeen?: number;
    pagesSeen?: number;
    costMicros?: number;
    keywords?: string[];
    completedKeywords?: string[];
  },
) {
  await db.metaAdLibraryIndexRun.updateMany({
    where: { id, status: "running" },
    data: { ...data, heartbeatAt: new Date() },
  });
}

export async function finishMetaAdIndexRun(
  db: Db,
  id: string,
  input: {
    status: "succeeded" | "failed" | "partial";
    adsSeen: number;
    pagesSeen: number;
    costMicros: number;
    error?: string;
    completedKeywords?: string[];
  },
) {
  await db.metaAdLibraryIndexRun.updateMany({
    where: { id },
    data: {
      status: input.status,
      adsSeen: input.adsSeen,
      pagesSeen: input.pagesSeen,
      costMicros: input.costMicros,
      error: input.error ?? null,
      ...(input.completedKeywords ? { completedKeywords: input.completedKeywords } : {}),
      finishedAt: new Date(),
      heartbeatAt: new Date(),
    },
  });
}

/**
 * Upserts one advertiser page into the segment index, merging domains and keeping first seen.
 * Safe to call after every keyword so a partial run is not lost.
 */
export async function upsertMetaAdIndexAdvertisers(
  db: Db,
  input: {
    segment: string;
    country?: string;
    keyword?: string;
    advertisers: Array<{
      pageKey: string;
      pageId?: string;
      pageName: string;
      pageUrl?: string;
      domains: string[];
      adLibraryUrl?: string;
      adCount?: number;
    }>;
  },
): Promise<number> {
  const country = input.country ?? "BR";
  const now = new Date();
  let upserts = 0;
  for (const item of input.advertisers) {
    if (!item.pageKey || !item.pageName) continue;
    const domains = [...new Set(item.domains.filter(Boolean))];
    await db.metaAdLibraryAdvertiser.upsert({
      where: {
        segment_country_pageKey: { segment: input.segment, country, pageKey: item.pageKey },
      },
      create: {
        id: randomUUID(),
        segment: input.segment,
        country,
        pageKey: item.pageKey,
        pageId: item.pageId ?? null,
        pageName: item.pageName,
        pageUrl: item.pageUrl ?? null,
        domains,
        adLibraryUrl: item.adLibraryUrl ?? null,
        adCount: item.adCount ?? 1,
        lastKeyword: input.keyword ?? null,
        firstSeenAt: now,
        lastSeenAt: now,
      },
      update: {
        pageName: item.pageName,
        ...(item.pageId ? { pageId: item.pageId } : {}),
        ...(item.pageUrl ? { pageUrl: item.pageUrl } : {}),
        ...(item.adLibraryUrl ? { adLibraryUrl: item.adLibraryUrl } : {}),
        lastKeyword: input.keyword ?? undefined,
        lastSeenAt: now,
        adCount: { increment: item.adCount ?? 1 },
      },
    });
    // Merge domains in a second write: Prisma array set/push can't union uniquely in one upsert.
    if (domains.length > 0) {
      const current = await db.metaAdLibraryAdvertiser.findUnique({
        where: {
          segment_country_pageKey: { segment: input.segment, country, pageKey: item.pageKey },
        },
        select: { domains: true },
      });
      const merged = [...new Set([...(current?.domains ?? []), ...domains])];
      await db.metaAdLibraryAdvertiser.update({
        where: {
          segment_country_pageKey: { segment: input.segment, country, pageKey: item.pageKey },
        },
        data: { domains: merged },
      });
    }
    upserts += 1;
  }
  return upserts;
}

export async function listMetaAdIndexAdvertisers(
  db: Db,
  segment: string,
  country = "BR",
): Promise<MetaAdIndexAdvertiser[]> {
  const rows = await db.metaAdLibraryAdvertiser.findMany({
    where: { segment, country },
    orderBy: { lastSeenAt: "desc" },
  });
  return rows.map((row) => ({
    pageKey: row.pageKey,
    ...(row.pageId ? { pageId: row.pageId } : {}),
    pageName: row.pageName,
    ...(row.pageUrl ? { pageUrl: row.pageUrl } : {}),
    domains: row.domains,
    ...(row.adLibraryUrl ? { adLibraryUrl: row.adLibraryUrl } : {}),
    adCount: row.adCount,
    ...(row.lastKeyword ? { lastKeyword: row.lastKeyword } : {}),
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
  }));
}

/** Lists recent persisted Meta Ad Library advertisers across all segments for a country. */
export async function listAllMetaAdIndexAdvertisers(
  db: Db,
  country = "BR",
  limit = 5_000,
): Promise<Array<{ pageName: string; domains: string[]; adLibraryUrl: string | null }>> {
  const rows = await db.metaAdLibraryAdvertiser.findMany({
    where: { country },
    select: { pageName: true, domains: true, adLibraryUrl: true },
    orderBy: { lastSeenAt: "desc" },
    take: limit,
  });
  return rows;
}

export async function countMetaAdIndex(
  db: Db,
  segment: string,
  country = "BR",
): Promise<{ pages: number; ads: number }> {
  const [pages, ads] = await Promise.all([
    db.metaAdLibraryAdvertiser.count({ where: { segment, country } }),
    db.metaAdLibraryAdvertiser.aggregate({
      where: { segment, country },
      _sum: { adCount: true },
    }),
  ]);
  return { pages, ads: ads._sum.adCount ?? 0 };
}

export async function metaAdLibraryIndexStatus(
  db: Db,
  segment = "contabilidade",
  country = "BR",
  now = new Date(),
) {
  const [running, last, queued, counts] = await Promise.all([
    db.metaAdLibraryIndexRun.findFirst({
      where: { segment, country, status: { in: ["running", "queued"] } },
      orderBy: { startedAt: "desc" },
    }),
    latestSuccessfulMetaAdIndexRun(db, segment, country),
    db.metaAdLibraryIndexRun.findFirst({
      where: { segment, country, status: "queued" },
      orderBy: { startedAt: "desc" },
    }),
    countMetaAdIndex(db, segment, country),
  ]);
  const builtAt = last?.finishedAt ?? null;
  return {
    segment,
    country,
    pages: counts.pages,
    ads: counts.ads,
    status:
      running?.status ??
      (counts.pages > 0 ? (metaAdIndexIsFresh(builtAt, now) ? "ready" : "stale") : "missing"),
    fresh: counts.pages > 0 && metaAdIndexIsFresh(builtAt, now),
    lastFinishedAt: builtAt?.toISOString() ?? null,
    lastCostMicros: last?.costMicros ?? 0,
    running: Boolean(running && running.status === "running"),
    queued: Boolean(queued),
  };
}

/** Loads the segment index for a search: advertisers plus whether it is fresh enough to skip a live pull. */
export async function loadMetaAdSegmentIndex(
  db: Db,
  segment: string,
  country = "BR",
  now = new Date(),
): Promise<{ advertisers: MetaAdIndexAdvertiser[]; fresh: boolean; builtAt: Date | null }> {
  const [advertisers, last] = await Promise.all([
    listMetaAdIndexAdvertisers(db, segment, country),
    latestSuccessfulMetaAdIndexRun(db, segment, country),
  ]);
  const builtAt = last?.finishedAt ?? (advertisers.length > 0 ? advertisers[0]!.lastSeenAt : null);
  return {
    advertisers,
    fresh: advertisers.length > 0 && metaAdIndexIsFresh(builtAt, now),
    builtAt,
  };
}
