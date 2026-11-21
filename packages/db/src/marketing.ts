import { createHash } from "node:crypto";
import type {
  ConnectMarketingChannelInput,
  ContentAsset,
  ContentPost,
  CreateContentPostInput,
  ListContentPostsInput,
  MarketingChannel,
  MarketingChannelStatus,
  MarketingPostFormat,
  MarketingPostPlatform,
  MarketingPostStatus,
  UpdateContentPostInput,
} from "@althius/contracts";
import {
  MARKETING_CHANNEL_STATUSES,
  MARKETING_POST_FORMATS,
  MARKETING_POST_PLATFORMS,
  MARKETING_POST_STATUSES,
} from "@althius/contracts";
import { canonicalPostApprovalPayload, isPublicApiUrl } from "@althius/core";
import type { Prisma, PrismaClient } from "./client.js";

export type MarketingOpResult<T> = { ok: true; value: T } | { ok: false; error: string };

type ChannelRow = {
  id: string;
  spaceId: string;
  platform: string;
  accountLabel: string;
  externalAccountId: string | null;
  connectionId: string | null;
  status: string;
  dailyLimit: number;
  lastError: string | null;
  lastVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type AssetRow = {
  id: string;
  postId: string;
  artifactId: string | null;
  url: string | null;
  mimeType: string;
  order: number;
  width: number | null;
  height: number | null;
};

type PostRowWithAssets = {
  id: string;
  spaceId: string;
  channelId: string | null;
  platform: string;
  format: string;
  title: string | null;
  caption: string;
  hashtags: string[];
  status: string;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  externalPostId: string | null;
  externalUrl: string | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  approvedHash: string | null;
  proposedByBotId: string | null;
  lastError: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  assets: AssetRow[];
};

const postInclude = {
  assets: { orderBy: [{ order: "asc" }, { id: "asc" }] },
} satisfies Prisma.ContentPostInclude;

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

function coercePostStatus(value: string): MarketingPostStatus {
  return (MARKETING_POST_STATUSES as readonly string[]).includes(value)
    ? (value as MarketingPostStatus)
    : "draft";
}

function coerceChannelStatus(value: string): MarketingChannelStatus {
  return (MARKETING_CHANNEL_STATUSES as readonly string[]).includes(value)
    ? (value as MarketingChannelStatus)
    : "connected";
}

export function toMarketingChannelDto(row: ChannelRow): MarketingChannel {
  return {
    id: row.id,
    spaceId: row.spaceId,
    platform: coercePlatform(row.platform),
    accountLabel: row.accountLabel,
    externalAccountId: row.externalAccountId,
    connectionId: row.connectionId,
    status: coerceChannelStatus(row.status),
    dailyLimit: row.dailyLimit,
    lastError: row.lastError,
    lastVerifiedAt: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAssetDto(row: AssetRow): ContentAsset {
  return {
    id: row.id,
    postId: row.postId,
    artifactId: row.artifactId,
    url: row.url,
    mimeType: row.mimeType,
    order: row.order,
    width: row.width,
    height: row.height,
  };
}

export function toContentPostDto(row: PostRowWithAssets): ContentPost {
  return {
    id: row.id,
    spaceId: row.spaceId,
    channelId: row.channelId,
    platform: coercePlatform(row.platform),
    format: coerceFormat(row.format),
    title: row.title,
    caption: row.caption,
    hashtags: [...row.hashtags],
    status: coercePostStatus(row.status),
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    externalPostId: row.externalPostId,
    externalUrl: row.externalUrl,
    approvedByUserId: row.approvedByUserId,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    approvedHash: row.approvedHash,
    proposedByBotId: row.proposedByBotId,
    lastError: row.lastError,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    assets: row.assets.map(toAssetDto),
  };
}

/** Deterministic SHA-256 hash over content fields (excluding scheduledAt). */
export function computeContentPostHash(input: {
  channelId: string | null;
  platform: string;
  format: string;
  title: string | null;
  caption: string;
  hashtags: readonly string[];
  assets: ReadonlyArray<{
    artifactId: string | null;
    url: string | null;
    mimeType: string;
    order: number;
  }>;
}): string {
  return createHash("sha256").update(canonicalPostApprovalPayload(input), "utf8").digest("hex");
}

export async function listMarketingChannels(
  prisma: Pick<PrismaClient, "marketingChannel">,
  spaceId: string,
): Promise<ChannelRow[]> {
  return prisma.marketingChannel.findMany({
    where: { spaceId },
    orderBy: [{ platform: "asc" }, { createdAt: "asc" }],
  });
}

export async function upsertMarketingChannel(
  prisma: Pick<PrismaClient, "marketingChannel">,
  spaceId: string,
  userId: string,
  input: ConnectMarketingChannelInput,
): Promise<ChannelRow> {
  const externalAccountId = input.externalAccountId?.trim() || `${input.platform}:default`;
  return prisma.marketingChannel.upsert({
    where: {
      spaceId_platform_externalAccountId: {
        spaceId,
        platform: input.platform,
        externalAccountId,
      },
    },
    create: {
      spaceId,
      platform: input.platform,
      accountLabel: input.accountLabel.trim(),
      externalAccountId,
      connectionId: input.connectionId?.trim() || null,
      status: "connected",
      dailyLimit: input.dailyLimit ?? 5,
      lastError: null,
      lastVerifiedAt: new Date(),
      createdByUserId: userId,
    },
    update: {
      accountLabel: input.accountLabel.trim(),
      connectionId: input.connectionId?.trim() || undefined,
      status: "connected",
      lastError: null,
      lastVerifiedAt: new Date(),
      ...(input.dailyLimit !== undefined ? { dailyLimit: input.dailyLimit } : {}),
    },
  });
}

export async function disconnectMarketingChannel(
  prisma: Pick<PrismaClient, "marketingChannel">,
  spaceId: string,
  id: string,
): Promise<MarketingOpResult<ChannelRow>> {
  const existing = await prisma.marketingChannel.findFirst({ where: { id, spaceId } });
  if (!existing) return { ok: false, error: "Channel not found." };
  await prisma.marketingChannel.updateMany({
    where: { id, spaceId },
    data: { status: "disconnected" },
  });
  const updated = await prisma.marketingChannel.findFirst({ where: { id, spaceId } });
  return updated ? { ok: true, value: updated } : { ok: false, error: "Channel not found." };
}

export async function listContentPosts(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  filter: ListContentPostsInput = {},
): Promise<PostRowWithAssets[]> {
  return prisma.contentPost.findMany({
    where: {
      spaceId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.platform ? { platform: filter.platform } : {}),
      ...(filter.from || filter.to
        ? {
            scheduledAt: {
              ...(filter.from ? { gte: new Date(filter.from) } : {}),
              ...(filter.to ? { lte: new Date(filter.to) } : {}),
            },
          }
        : {}),
    },
    include: postInclude,
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
    take: filter.limit ?? 100,
  });
}

export async function getContentPost(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  id: string,
): Promise<PostRowWithAssets | null> {
  return prisma.contentPost.findFirst({
    where: { id, spaceId },
    include: postInclude,
  });
}

export async function createContentPost(
  prisma: Pick<PrismaClient, "contentPost" | "marketingChannel">,
  spaceId: string,
  actor: { userId: string; botId?: string | null | undefined },
  input: CreateContentPostInput,
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const channelId = input.channelId ?? null;
  if (channelId) {
    const channel = await prisma.marketingChannel.findFirst({
      where: { id: channelId, spaceId },
      select: { id: true, platform: true },
    });
    if (!channel) return { ok: false, error: "Marketing channel not found." };
    if (channel.platform !== input.platform) {
      return { ok: false, error: "Channel platform does not match post platform." };
    }
  }
  const initialStatus = actor.botId ? "proposed" : (input.status ?? "draft");
  const created = await prisma.contentPost.create({
    data: {
      spaceId,
      channelId,
      platform: input.platform,
      format: input.format ?? "post",
      title: input.title?.trim() || null,
      caption: input.caption.trim(),
      hashtags: input.hashtags ?? [],
      status: initialStatus,
      scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      proposedByBotId: actor.botId ?? null,
      createdByUserId: actor.userId,
      assets: input.assets?.length
        ? {
            create: input.assets.map((asset, index) => ({
              spaceId,
              artifactId: asset.artifactId ?? null,
              url: asset.url ?? null,
              mimeType: asset.mimeType ?? "image/jpeg",
              order: asset.order ?? index,
              width: asset.width ?? null,
              height: asset.height ?? null,
            })),
          }
        : undefined,
    },
    include: postInclude,
  });
  return { ok: true, value: created };
}

function sameAssets(
  before: readonly AssetRow[],
  incoming: NonNullable<UpdateContentPostInput["assets"]>,
): boolean {
  if (before.length !== incoming.length) return false;
  return before.every((asset, index) => {
    const next = incoming[index];
    return (
      next !== undefined &&
      (asset.artifactId ?? null) === (next.artifactId ?? null) &&
      (asset.url ?? null) === (next.url ?? null) &&
      asset.mimeType === (next.mimeType ?? "image/jpeg") &&
      asset.order === (next.order ?? index)
    );
  });
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export async function updateContentPost(
  prisma: Pick<PrismaClient, "contentPost" | "contentAsset" | "marketingChannel" | "$transaction">,
  spaceId: string,
  input: UpdateContentPostInput & { isBot?: boolean | undefined },
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const before = await getContentPost(prisma, spaceId, input.id);
  if (!before) return { ok: false, error: "Post not found." };
  if (before.status === "published" || before.status === "publishing") {
    return { ok: false, error: "Cannot edit a post that is publishing or already published." };
  }

  const nextPlatform = input.platform ?? coercePlatform(before.platform);
  const nextChannelId = input.channelId !== undefined ? input.channelId : before.channelId;
  if (nextChannelId) {
    const channel = await prisma.marketingChannel.findFirst({
      where: { id: nextChannelId, spaceId },
      select: { id: true, platform: true },
    });
    if (!channel) return { ok: false, error: "Marketing channel not found." };
    if (channel.platform !== nextPlatform) {
      return { ok: false, error: "Channel platform does not match post platform." };
    }
  }

  const contentChanged =
    (input.channelId !== undefined && input.channelId !== before.channelId) ||
    (input.platform !== undefined && input.platform !== before.platform) ||
    (input.format !== undefined && input.format !== before.format) ||
    (input.title !== undefined && (input.title?.trim() || null) !== before.title) ||
    (input.caption !== undefined && input.caption.trim() !== before.caption) ||
    (input.hashtags !== undefined && !sameStringArray(before.hashtags, input.hashtags)) ||
    (input.assets !== undefined && !sameAssets(before.assets, input.assets));

  const wasApproved = before.status === "approved" || before.status === "scheduled";
  const shouldInvalidateApproval = wasApproved && (Boolean(input.isBot) || contentChanged);

  const updated = await prisma.$transaction(async (tx) => {
    if (input.assets !== undefined) {
      await tx.contentAsset.deleteMany({ where: { postId: before.id, spaceId } });
      if (input.assets.length > 0) {
        await tx.contentAsset.createMany({
          data: input.assets.map((asset, index) => ({
            spaceId,
            postId: before.id,
            artifactId: asset.artifactId ?? null,
            url: asset.url ?? null,
            mimeType: asset.mimeType ?? "image/jpeg",
            order: asset.order ?? index,
            width: asset.width ?? null,
            height: asset.height ?? null,
          })),
        });
      }
    }
    return tx.contentPost.update({
      where: { id: before.id },
      data: {
        ...(input.channelId !== undefined ? { channelId: input.channelId } : {}),
        ...(input.platform !== undefined ? { platform: input.platform } : {}),
        ...(input.format !== undefined ? { format: input.format } : {}),
        ...(input.title !== undefined ? { title: input.title?.trim() || null } : {}),
        ...(input.caption !== undefined ? { caption: input.caption.trim() } : {}),
        ...(input.hashtags !== undefined ? { hashtags: input.hashtags } : {}),
        ...(input.scheduledAt !== undefined
          ? { scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null }
          : {}),
        ...(shouldInvalidateApproval
          ? {
              status: "proposed",
              approvedHash: null,
              approvedAt: null,
              approvedByUserId: null,
            }
          : {}),
      },
      include: postInclude,
    });
  });

  return { ok: true, value: updated };
}

export async function approveContentPost(
  prisma: Pick<PrismaClient, "contentPost" | "marketingChannel">,
  spaceId: string,
  input: { id: string; userId: string; apiUrl?: string | undefined; isBot?: boolean | undefined },
): Promise<MarketingOpResult<PostRowWithAssets>> {
  if (input.isBot) return { ok: false, error: "Bots cannot approve posts." };
  const post = await getContentPost(prisma, spaceId, input.id);
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "published" || post.status === "publishing") {
    return { ok: false, error: "Post is already published." };
  }
  if (post.channelId) {
    const channel = await prisma.marketingChannel.findFirst({
      where: { id: post.channelId, spaceId },
      select: { status: true },
    });
    if (channel?.status !== "connected") {
      return { ok: false, error: "needs_reconnect: Channel must be connected before approval." };
    }
  }
  if (post.assets.length > 0 && !isPublicApiUrl(input.apiUrl)) {
    return {
      ok: false,
      error: "api_url_not_public: Public HTTPS API_URL is required for posts with media assets.",
    };
  }
  const approvedHash = computeContentPostHash(post);
  await prisma.contentPost.updateMany({
    where: { id: post.id, spaceId },
    data: {
      status: "approved",
      approvedByUserId: input.userId,
      approvedAt: new Date(),
      approvedHash,
      lastError: null,
    },
  });
  const refreshed = await getContentPost(prisma, spaceId, post.id);
  return refreshed ? { ok: true, value: refreshed } : { ok: false, error: "Post not found." };
}

export async function rejectContentPost(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  input: { id: string; reason?: string | undefined },
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const post = await getContentPost(prisma, spaceId, input.id);
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "published") return { ok: false, error: "Cannot reject a published post." };
  await prisma.contentPost.updateMany({
    where: { id: post.id, spaceId },
    data: {
      status: "rejected",
      approvedHash: null,
      approvedAt: null,
      approvedByUserId: null,
      lastError: input.reason?.trim() || null,
    },
  });
  const refreshed = await getContentPost(prisma, spaceId, post.id);
  return refreshed ? { ok: true, value: refreshed } : { ok: false, error: "Post not found." };
}

/** Deletes a post (and its assets, by cascade). A post being published right now cannot be deleted. */
export async function deleteContentPost(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  input: { id: string },
): Promise<MarketingOpResult<{ deleted: boolean }>> {
  const post = await prisma.contentPost.findFirst({
    where: { id: input.id, spaceId },
    select: { id: true, status: true },
  });
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "publishing") {
    return { ok: false, error: "Post is being published and cannot be deleted right now." };
  }
  const result = await prisma.contentPost.deleteMany({ where: { id: post.id, spaceId } });
  return { ok: true, value: { deleted: result.count > 0 } };
}

export async function markContentPostPublished(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  input: { id: string; externalPostId?: string | undefined; externalUrl?: string | undefined },
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const post = await getContentPost(prisma, spaceId, input.id);
  if (!post) return { ok: false, error: "Post not found." };
  await prisma.contentPost.updateMany({
    where: { id: post.id, spaceId },
    data: {
      status: "published",
      publishedAt: new Date(),
      externalPostId: input.externalPostId ?? post.externalPostId,
      externalUrl: input.externalUrl ?? post.externalUrl,
      lastError: null,
      leaseUntil: null,
    },
  });
  const refreshed = await getContentPost(prisma, spaceId, post.id);
  return refreshed ? { ok: true, value: refreshed } : { ok: false, error: "Post not found." };
}

export async function duplicateContentPost(
  prisma: Pick<PrismaClient, "contentPost">,
  spaceId: string,
  userId: string,
  input: { id: string; platform?: MarketingPostPlatform | undefined; scheduledAt?: string | null },
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const source = await getContentPost(prisma, spaceId, input.id);
  if (!source) return { ok: false, error: "Post not found." };
  const copy = await prisma.contentPost.create({
    data: {
      spaceId,
      channelId: input.platform && input.platform !== source.platform ? null : source.channelId,
      platform: input.platform ?? source.platform,
      format: source.format,
      title: source.title,
      caption: source.caption,
      hashtags: [...source.hashtags],
      status: "draft",
      scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      createdByUserId: userId,
      assets: source.assets.length
        ? {
            create: source.assets.map((asset) => ({
              spaceId,
              artifactId: asset.artifactId,
              url: asset.url,
              mimeType: asset.mimeType,
              order: asset.order,
              width: asset.width,
              height: asset.height,
            })),
          }
        : undefined,
    },
    include: postInclude,
  });
  return { ok: true, value: copy };
}

export async function verifyContentPostChannel(
  prisma: Pick<PrismaClient, "contentPost" | "marketingChannel">,
  spaceId: string,
  id: string,
): Promise<MarketingOpResult<PostRowWithAssets>> {
  const post = await getContentPost(prisma, spaceId, id);
  if (!post) return { ok: false, error: "Post not found." };
  if (post.channelId) {
    await prisma.marketingChannel.updateMany({
      where: { id: post.channelId, spaceId },
      data: { lastVerifiedAt: new Date() },
    });
  }
  return { ok: true, value: post };
}
