import {
  addressKey,
  type InstagramEngagementSummary,
  type InstagramUnmatchedHandle,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { recordProviderCost } from "./provider-costs.js";

export const INSTAGRAM_ENGAGEMENT_COST_SOURCE_PREFIX = "ig-engagement:";

export async function getMonthlyInstagramEngagementSpendUsd(
  prisma: Pick<PrismaClient, "space" | "platformProviderCost">,
  spaceId: string,
  monthStart: Date,
): Promise<number> {
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  if (!space) return 0;
  const agg = await prisma.platformProviderCost.aggregate({
    where: {
      organizationId: space.organizationId,
      provider: "apify",
      kind: "spent",
      source: { startsWith: `${INSTAGRAM_ENGAGEMENT_COST_SOURCE_PREFIX}${spaceId}:` },
      // Calendar month in UTC, the same month the caller derives monthStart from. nextMonthStart() reads
      // its argument in the credit time zone (America/Sao_Paulo), so a UTC midnight on the 1st falls in
      // the previous local month and the window collapsed to the first 3 hours.
      createdAt: {
        gte: monthStart,
        lt: new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1)),
      },
    },
    _sum: { costMicros: true },
  });
  return Number(agg._sum.costMicros ?? 0n) / 1_000_000;
}

export async function recordInstagramEngagementSpendUsd(
  prisma: Pick<PrismaClient, "space" | "platformProviderCost">,
  spaceId: string,
  spendUsd: number,
  sourceSuffix: string,
): Promise<void> {
  if (!Number.isFinite(spendUsd) || spendUsd <= 0) return;
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  if (!space) return;
  await recordProviderCost(prisma, {
    organizationId: space.organizationId,
    provider: "apify",
    costMicros: Math.round(spendUsd * 1_000_000),
    source: `${INSTAGRAM_ENGAGEMENT_COST_SOURCE_PREFIX}${spaceId}:${sourceSuffix}`,
  });
}

export function normalizeInstagramHandle(raw: string): string {
  return addressKey("instagram", raw);
}

export async function getInstagramEngagementSummary(
  prisma: Pick<PrismaClient, "instagramEngagement">,
  spaceId: string,
  limit = 100,
): Promise<InstagramEngagementSummary> {
  const [matchedRows, totalEngagements, unmatchedCount] = await Promise.all([
    prisma.instagramEngagement.findMany({
      where: { spaceId, matchedAccountId: { not: null } },
      orderBy: [{ occurredAt: "desc" }],
      take: limit,
      include: {
        matchedAccount: { select: { id: true, name: true, domain: true } },
      },
    }),
    prisma.instagramEngagement.count({ where: { spaceId, matchedAccountId: { not: null } } }),
    prisma.instagramEngagement.count({ where: { spaceId, matchedAccountId: null } }),
  ]);

  const companyIds = new Set<string>();
  const matched = matchedRows.flatMap((row) => {
    if (!row.matchedAccount) return [];
    companyIds.add(row.matchedAccount.id);
    const confidence: "high" | "medium" | "low" =
      row.confidence === "high" || row.confidence === "medium" || row.confidence === "low"
        ? row.confidence
        : "low";
    return [
      {
        id: row.id,
        accountId: row.matchedAccount.id,
        accountName: row.matchedAccount.name,
        accountDomain: row.matchedAccount.domain,
        handle: row.handle,
        kind: row.kind === "like" ? ("like" as const) : ("comment" as const),
        postId: row.postId,
        postUrl: row.postUrl,
        commentText: row.commentText,
        confidence,
        matchReason: row.matchReason,
        occurredAt: row.occurredAt.toISOString(),
      },
    ];
  });

  return {
    matchedCompaniesCount: companyIds.size,
    totalEngagements,
    unmatchedCount,
    matched,
  };
}

export async function listInstagramUnmatchedHandles(
  prisma: Pick<PrismaClient, "instagramEngagement" | "instagramProfileCache">,
  spaceId: string,
  limit = 50,
): Promise<InstagramUnmatchedHandle[]> {
  const rows = await prisma.instagramEngagement.findMany({
    where: { spaceId, matchedAccountId: null },
    orderBy: [{ occurredAt: "desc" }],
    take: limit * 4,
    select: { handle: true, kind: true, occurredAt: true },
  });

  if (rows.length === 0) return [];
  const byHandle = new Map<
    string,
    { lastKind: "comment" | "like"; interactions: number; lastOccurredAt: Date }
  >();
  for (const row of rows) {
    const existing = byHandle.get(row.handle);
    if (!existing) {
      byHandle.set(row.handle, {
        lastKind: row.kind === "like" ? "like" : "comment",
        interactions: 1,
        lastOccurredAt: row.occurredAt,
      });
    } else {
      existing.interactions += 1;
      if (row.occurredAt > existing.lastOccurredAt) {
        existing.lastOccurredAt = row.occurredAt;
      }
    }
  }

  const handles = [...byHandle.keys()].slice(0, limit);
  const profiles = await prisma.instagramProfileCache.findMany({
    where: { spaceId, handle: { in: handles } },
    select: {
      handle: true,
      isBusinessAccount: true,
      businessCategory: true,
      externalUrl: true,
    },
  });
  const profileMap = new Map(profiles.map((p) => [p.handle, p]));

  return handles.map((handle) => {
    const agg = byHandle.get(handle)!;
    const profile = profileMap.get(handle);
    return {
      handle,
      lastKind: agg.lastKind,
      interactions: agg.interactions,
      isBusinessAccount: profile?.isBusinessAccount ?? false,
      businessCategory: profile?.businessCategory ?? null,
      externalUrl: profile?.externalUrl ?? null,
      lastOccurredAt: agg.lastOccurredAt.toISOString(),
    };
  });
}

/**
 * LGPD right-to-be-forgotten helper: removes cached profile, raw engagements, and stored
 * `instagram` contact handles for the specified Instagram handle within the space.
 */
export async function forgetInstagramHandle(
  prisma: Pick<
    PrismaClient,
    "instagramEngagement" | "instagramProfileCache" | "targetContactHandle" | "$transaction"
  >,
  spaceId: string,
  rawHandle: string,
): Promise<boolean> {
  const handle = normalizeInstagramHandle(rawHandle);
  if (!handle) return false;
  return prisma.$transaction(async (tx) => {
    const [eng, cache, contactHandles] = await Promise.all([
      tx.instagramEngagement.deleteMany({ where: { spaceId, handle } }),
      tx.instagramProfileCache.deleteMany({ where: { spaceId, handle } }),
      tx.targetContactHandle.deleteMany({
        where: { spaceId, kind: "instagram", value: { in: [handle, `@${handle}`] } },
      }),
    ]);
    return eng.count + cache.count + contactHandles.count > 0;
  });
}

export async function pruneExpiredInstagramData(
  prisma: Pick<PrismaClient, "instagramEngagement" | "instagramProfileCache">,
  now = new Date(),
  spaceId?: string,
): Promise<{ engagementsDeleted: number; profilesDeleted: number }> {
  const where = {
    ...(spaceId ? { spaceId } : {}),
    expiresAt: { lt: now },
  };
  const [eng, cache] = await Promise.all([
    prisma.instagramEngagement.deleteMany({ where }),
    prisma.instagramProfileCache.deleteMany({ where }),
  ]);
  return { engagementsDeleted: eng.count, profilesDeleted: cache.count };
}
