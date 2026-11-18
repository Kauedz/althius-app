import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { MarketingPostFormat, MarketingPostPlatform } from "@althius/contracts";
import { MARKETING_POST_FORMATS, MARKETING_POST_PLATFORMS } from "@althius/contracts";
import { isPublicApiUrl } from "@althius/core";
import { signArtifactDownloadUrl } from "@althius/core/node/artifact-url";
import type { PrismaClient } from "@althius/db";
import { computeContentPostHash } from "@althius/db";
import { getLogger } from "@althius/logging";
import { type ComposioSchemaGuard, createComposioSchemaGuard } from "./composio-schema-guard.js";
import { type MarketingMediaItem, publishMarketingPostViaComposio } from "./marketing-actions.js";

const MISSED_WINDOW_MS = 6 * 60 * 60 * 1000;
const LEASE_MS = 5 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 5;

export type PublishDuePostsResult = {
  published: number;
  missed: number;
  failed: number;
  uncertain: number;
  deferred: number;
};

export interface MarketingDispatcherDeps {
  prisma: Pick<PrismaClient, "$queryRaw" | "contentPost" | "connection">;
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  schemaGuard?: ComposioSchemaGuard;
  apiUrl?: string;
  signingSecret?: string;
  enabled?: boolean;
  batchSize?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  pollAttempts?: number;
  pollIntervalMs?: number;
}

function coercePlatform(value: string): MarketingPostPlatform {
  return (MARKETING_POST_PLATFORMS as readonly string[]).includes(value)
    ? (value as MarketingPostPlatform)
    : "linkedin";
}

function coerceFormat(value: string): MarketingPostFormat {
  return (MARKETING_POST_FORMATS as readonly string[]).includes(value)
    ? (value as MarketingPostFormat)
    : "post";
}

function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function resolveMediaItems(
  assets: ReadonlyArray<{ artifactId: string | null; url: string | null; mimeType: string }>,
  platform: MarketingPostPlatform,
  apiUrl: string | undefined,
  signingSecret: string | undefined,
): { ok: true; media: MarketingMediaItem[] } | { ok: false; error: string } {
  const media: MarketingMediaItem[] = [];
  for (const asset of assets) {
    if (asset.artifactId) {
      if (!apiUrl || !isPublicApiUrl(apiUrl) || !signingSecret) {
        return {
          ok: false,
          error: "Public API_URL and signing secret are required to sign media artifacts.",
        };
      }
      // Videos are served as uploaded. Instagram needs an opaque JPEG in a supported aspect
      // ratio; LinkedIn takes JPEG and PNG as they are.
      const isVideo = asset.mimeType.startsWith("video/");
      const asIs =
        isVideo ||
        (platform === "linkedin" &&
          (asset.mimeType === "image/jpeg" || asset.mimeType === "image/png"));
      const signed = signArtifactDownloadUrl({
        baseUrl: apiUrl,
        secret: signingSecret,
        artifactId: asset.artifactId,
        ...(asIs ? {} : { format: "jpeg" as const }),
      });
      if (!signed) {
        return {
          ok: false,
          error: "Could not sign media artifact URL.",
        };
      }
      media.push({
        url: signed,
        mimeType: asset.mimeType,
      });
      continue;
    }
    if (asset.url) {
      if (!asset.url.startsWith("https://")) {
        return { ok: false, error: "External media asset URLs must use HTTPS." };
      }
      media.push({ url: asset.url, mimeType: asset.mimeType });
    }
  }
  return { ok: true, media };
}

/**
 * Claims and publishes due approved posts in Postgres using `FOR UPDATE SKIP LOCKED` +
 * `leaseUntil`. Always a no-op unless `enabled` (`MARKETING_POST_PUBLISHING_ENABLED`) is true.
 */
export async function publishDuePosts(
  deps: MarketingDispatcherDeps,
): Promise<PublishDuePostsResult> {
  const counts: PublishDuePostsResult = {
    published: 0,
    missed: 0,
    failed: 0,
    uncertain: 0,
    deferred: 0,
  };
  if (!deps.enabled) return counts;

  const now = (deps.now ?? (() => new Date()))();
  const missedCutoff = new Date(now.getTime() - MISSED_WINDOW_MS);
  const leaseUntil = new Date(now.getTime() + LEASE_MS);
  const batchSize = Math.max(1, deps.batchSize ?? DEFAULT_BATCH_SIZE);
  const schemaGuard = deps.schemaGuard ?? createComposioSchemaGuard();

  const missedUpdate = await deps.prisma.contentPost.updateMany({
    where: {
      status: "scheduled",
      scheduledAt: { lt: missedCutoff },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    data: {
      status: "missed",
      leaseUntil: null,
      lastError: "Scheduled window expired (>6h).",
    },
  });
  counts.missed = missedUpdate.count;

  const claimed = await deps.prisma.$queryRaw<Array<{ id: string }>>`
    WITH due AS (
      SELECT id FROM content_posts
      WHERE status = 'scheduled'
        AND "scheduledAt" IS NOT NULL
        AND "scheduledAt" <= ${now}
        AND "scheduledAt" >= ${missedCutoff}
        AND "approvedAt" IS NOT NULL
        AND "approvedHash" IS NOT NULL
        AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
      ORDER BY "scheduledAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${batchSize}
    )
    UPDATE content_posts p
    SET "leaseUntil" = ${leaseUntil}
    FROM due
    WHERE p.id = due.id
    RETURNING p.id`;

  if (claimed.length === 0) return counts;

  const composio = await deps.composio().catch(() => undefined);

  for (const { id } of claimed) {
    const post = await deps.prisma.contentPost.findUnique({
      where: { id },
      include: {
        channel: true,
        assets: { orderBy: [{ order: "asc" }, { id: "asc" }] },
      },
    });
    if (!post) continue;
    if (post.status !== "scheduled") continue;

    const platform = coercePlatform(post.platform);
    const format = coerceFormat(post.format);
    const currentHash = computeContentPostHash({
      channelId: post.channelId,
      platform,
      format,
      title: post.title,
      caption: post.caption,
      hashtags: post.hashtags,
      assets: post.assets.map((asset) => ({
        artifactId: asset.artifactId,
        url: asset.url,
        mimeType: asset.mimeType,
        order: asset.order,
        width: asset.width,
        height: asset.height,
      })),
    });

    if (!post.approvedHash || currentHash !== post.approvedHash || !post.approvedByUserId) {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "proposed",
          approvedAt: null,
          approvedByUserId: null,
          approvedHash: null,
          leaseUntil: null,
          lastError: "Post content changed after approval.",
        },
      });
      counts.failed += 1;
      continue;
    }

    const channel = post.channel;
    if (channel?.status !== "connected") {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "failed",
          leaseUntil: null,
          lastError: "Channel is not connected.",
        },
      });
      counts.failed += 1;
      continue;
    }

    const publishedToday = await deps.prisma.contentPost.count({
      where: {
        spaceId: post.spaceId,
        channelId: channel.id,
        status: { in: ["published", "uncertain"] },
        OR: [{ publishedAt: { gte: utcDayStart(now) } }, { updatedAt: { gte: utcDayStart(now) } }],
      },
    });
    if (publishedToday >= channel.dailyLimit) {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: { leaseUntil: null },
      });
      counts.deferred += 1;
      continue;
    }

    const connection = await deps.prisma.connection.findFirst({
      where: {
        spaceId: post.spaceId,
        connectorId: "composio",
        provider: platform,
        status: "connected",
        ...(channel.connectionId ? { id: channel.connectionId } : {}),
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
    });

    if (!composio || !connection) {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "failed",
          leaseUntil: null,
          lastError: `Connected ${platform} account unavailable.`,
        },
      });
      counts.failed += 1;
      continue;
    }

    const mediaRes = resolveMediaItems(
      post.assets,
      coercePlatform(post.platform),
      deps.apiUrl,
      deps.signingSecret,
    );
    if (!mediaRes.ok) {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "failed",
          leaseUntil: null,
          lastError: mediaRes.error,
        },
      });
      counts.failed += 1;
      continue;
    }

    await deps.prisma.contentPost.update({
      where: { id: post.id },
      data: {
        status: "publishing",
        attempts: { increment: 1 },
        leaseUntil: new Date(now.getTime() + LEASE_MS),
      },
    });

    const context: AdapterContext = {
      operationId: `marketing.publish.${post.id}`,
      traceId: randomUUID(),
      spaceId: post.spaceId,
      userId: connection.userId,
      signal: AbortSignal.timeout(60_000),
      connectedConnections: [
        {
          id: connection.id,
          connectorId: "composio",
          externalId: connection.provider,
          displayName: connection.displayName,
          ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
        },
      ],
      connectedProviders: [connection.provider],
    };

    const result = await publishMarketingPostViaComposio({
      composio,
      schemaGuard,
      context,
      platform,
      format,
      externalAccountId: channel.externalAccountId,
      caption: post.caption,
      hashtags: post.hashtags,
      media: mediaRes.media,
      sleep: deps.sleep,
      pollAttempts: deps.pollAttempts,
      pollIntervalMs: deps.pollIntervalMs,
    });

    if (result.ok) {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "published",
          publishedAt: now,
          externalPostId: result.externalPostId,
          externalUrl: result.externalUrl,
          lastError: null,
          leaseUntil: null,
        },
      });
      counts.published += 1;
    } else if (result.outcome === "uncertain") {
      getLogger().warn("marketing post publish ended in uncertain state", {
        postId: post.id,
        spaceId: post.spaceId,
        platform,
        error: result.error,
      });
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "uncertain",
          lastError: result.error,
          leaseUntil: null,
        },
      });
      counts.uncertain += 1;
    } else {
      await deps.prisma.contentPost.update({
        where: { id: post.id },
        data: {
          status: "failed",
          lastError: result.error,
          leaseUntil: null,
        },
      });
      counts.failed += 1;
    }
  }

  return counts;
}
