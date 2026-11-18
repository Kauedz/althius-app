import type { ConnectorProvider } from "@althius/adapter-kit";
import type {
  CreateContentPostInput,
  MarketingAdPlatform,
  MarketingPostFormat,
  MarketingPostPlatform,
  MarketingPostStatus,
  UpdateContentPostInput,
} from "@althius/contracts";
import {
  MARKETING_AD_PLATFORMS,
  MARKETING_POST_FORMATS,
  MARKETING_POST_PLATFORMS,
  MARKETING_POST_STATUSES,
} from "@althius/contracts";
import { parseArtifactRef } from "@althius/core/node/artifact-url";
import type { PrismaClient } from "@althius/db";
import {
  createContentPost,
  getAdsOverview,
  getMonthlyInstagramEngagementSpendUsd,
  listContentPosts,
  listMarketingChannels,
  updateContentPost,
} from "@althius/db";
import { syncSpaceAds } from "./ads-sync.js";
import { createComposioSchemaGuard } from "./composio-schema-guard.js";
import { collectInstagramEngagement } from "./instagram-engagement.js";

const botAdsSchemaGuard = createComposioSchemaGuard();

export interface MarketingToolsDeps {
  prisma: PrismaClient;
  marketingPostsEnabled?: boolean;
  marketingAdsDashboardEnabled?: boolean;
  instagramEngagementEnabled?: boolean;
  instagramEngagementLikesEnabled?: boolean;
  composio?: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  apifyToken?: () => Promise<string | undefined>;
}

function asOneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function parseIsoOrError(
  value: unknown,
): { ok: true; iso: string | null | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, iso: undefined };
  if (value === null || value === "") return { ok: true, iso: null };
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: `Invalid scheduledAt ISO datetime: ${String(value)}` };
  }
  return { ok: true, iso: date.toISOString() };
}

function parseHashtags(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((entry) => String(entry).trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
    .slice(0, 30);
}

function parseAssets(value: unknown): CreateContentPostInput["assets"] | undefined {
  if (!Array.isArray(value)) return undefined;
  const assets: NonNullable<CreateContentPostInput["assets"]> = [];
  for (const [index, raw] of value.slice(0, 10).entries()) {
    if (typeof raw === "string") {
      const artifactId = parseArtifactRef(raw);
      if (artifactId) {
        assets.push({ artifactId, mimeType: "image/jpeg", order: index });
      } else if (raw.startsWith("https://")) {
        assets.push({ url: raw, mimeType: "image/jpeg", order: index });
      }
      continue;
    }
    if (typeof raw === "object" && raw !== null) {
      const obj = raw as Record<string, unknown>;
      const rawUrl = typeof obj.url === "string" ? obj.url.trim() : "";
      const refFromUrl = rawUrl ? parseArtifactRef(rawUrl) : undefined;
      const artifactId =
        typeof obj.artifactId === "string" && obj.artifactId.trim()
          ? obj.artifactId.trim()
          : refFromUrl;
      const mimeType =
        typeof obj.mimeType === "string" && obj.mimeType.trim()
          ? obj.mimeType.trim()
          : "image/jpeg";
      const order = typeof obj.order === "number" ? obj.order : index;
      if (artifactId) {
        assets.push({ artifactId, mimeType, order });
      } else if (rawUrl.startsWith("https://")) {
        assets.push({ url: rawUrl, mimeType, order });
      }
    }
  }
  return assets;
}

export async function contentCalendarListTool(
  deps: MarketingToolsDeps,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!deps.marketingPostsEnabled) {
    return { error: "Marketing calendar is disabled." };
  }
  const platform = asOneOf<MarketingPostPlatform>(args.platform, MARKETING_POST_PLATFORMS);
  const status = asOneOf<MarketingPostStatus>(args.status, MARKETING_POST_STATUSES);
  const from = typeof args.from === "string" ? args.from : undefined;
  const to = typeof args.to === "string" ? args.to : undefined;
  const limit = typeof args.limit === "number" ? Math.min(200, Math.max(1, args.limit)) : 50;

  const [posts, channels] = await Promise.all([
    listContentPosts(deps.prisma, spaceId, { platform, status, from, to, limit }),
    listMarketingChannels(deps.prisma, spaceId),
  ]);

  return {
    channels: channels.map((c) => ({
      id: c.id,
      platform: c.platform,
      accountLabel: c.accountLabel,
      status: c.status,
      dailyLimit: c.dailyLimit,
    })),
    posts: posts.map((p) => ({
      id: p.id,
      platform: p.platform,
      format: p.format,
      status: p.status,
      channelId: p.channelId,
      title: p.title,
      caption: p.caption,
      hashtags: p.hashtags,
      scheduledAt: p.scheduledAt,
      publishedAt: p.publishedAt,
      externalUrl: p.externalUrl,
      lastError: p.lastError,
      assetsCount: p.assets.length,
    })),
  };
}

export async function contentPostProposeTool(
  deps: MarketingToolsDeps,
  input: { spaceId: string; botId: string; userId: string },
  args: Record<string, unknown>,
) {
  if (!deps.marketingPostsEnabled) {
    return { error: "Marketing calendar is disabled." };
  }
  const platform = asOneOf<MarketingPostPlatform>(args.platform, MARKETING_POST_PLATFORMS);
  if (!platform) {
    return { error: "platform must be 'instagram' or 'linkedin'." };
  }
  const caption = String(args.caption ?? "").trim();
  if (!caption) return { error: "caption is required." };

  const format = asOneOf<MarketingPostFormat>(args.format, MARKETING_POST_FORMATS) ?? "post";
  const parsedDate = parseIsoOrError(args.scheduledAt);
  if (!parsedDate.ok) return { error: parsedDate.error };

  const channels = await listMarketingChannels(deps.prisma, input.spaceId);
  const requestedChannelId =
    typeof args.channelId === "string" && args.channelId.trim() ? args.channelId.trim() : null;
  const defaultChannel = channels.find((c) => c.platform === platform && c.status === "connected");
  const channelId = requestedChannelId ?? defaultChannel?.id ?? null;

  const payload: CreateContentPostInput = {
    channelId,
    platform,
    format,
    title: typeof args.title === "string" && args.title.trim() ? args.title.trim() : null,
    caption,
    hashtags: parseHashtags(args.hashtags) ?? [],
    // Bot proposals never self-approve or enter scheduled queue directly.
    status: "proposed",
    scheduledAt: parsedDate.iso ?? null,
    assets: parseAssets(args.assets),
  };

  const result = await createContentPost(
    deps.prisma,
    input.spaceId,
    { userId: input.userId, botId: input.botId },
    payload,
  );
  if (!result.ok) return { error: result.error };
  return {
    post: result.value,
    requiresApproval: true,
    note: "Saved as 'proposed' in the Marketing calendar. A person must approve it before publishing.",
  };
}

export async function contentPostUpdateTool(
  deps: MarketingToolsDeps,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!deps.marketingPostsEnabled) {
    return { error: "Marketing calendar is disabled." };
  }
  const id = String(args.id ?? "").trim();
  if (!id) return { error: "id is required." };

  const parsedDate = parseIsoOrError(args.scheduledAt);
  if (!parsedDate.ok) return { error: parsedDate.error };

  const payload: UpdateContentPostInput = {
    id,
    ...(args.channelId !== undefined
      ? { channelId: args.channelId === null ? null : String(args.channelId) }
      : {}),
    ...(args.platform !== undefined
      ? { platform: asOneOf<MarketingPostPlatform>(args.platform, MARKETING_POST_PLATFORMS) }
      : {}),
    ...(args.format !== undefined
      ? { format: asOneOf<MarketingPostFormat>(args.format, MARKETING_POST_FORMATS) }
      : {}),
    ...(args.title !== undefined
      ? { title: args.title === null ? null : String(args.title).trim() || null }
      : {}),
    ...(args.caption !== undefined ? { caption: String(args.caption).trim() } : {}),
    ...(args.hashtags !== undefined ? { hashtags: parseHashtags(args.hashtags) } : {}),
    ...(args.scheduledAt !== undefined ? { scheduledAt: parsedDate.iso } : {}),
    ...(args.assets !== undefined ? { assets: parseAssets(args.assets) } : {}),
  };

  const result = await updateContentPost(deps.prisma, spaceId, { ...payload, isBot: true });
  if (!result.ok) return { error: result.error };
  return {
    post: result.value,
    reapprovalRequired: result.value.status === "proposed",
  };
}

export async function adsOverviewTool(
  deps: MarketingToolsDeps,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!deps.marketingAdsDashboardEnabled) {
    return { error: "Ads dashboard is disabled." };
  }
  const platform = asOneOf<MarketingAdPlatform>(args.platform, MARKETING_AD_PLATFORMS);
  const adAccountId =
    typeof args.adAccountId === "string" && args.adAccountId.trim()
      ? args.adAccountId.trim()
      : undefined;
  const from = typeof args.from === "string" ? args.from : undefined;
  const to = typeof args.to === "string" ? args.to : undefined;
  const includeToday = args.includeToday === true;

  return getAdsOverview(deps.prisma, spaceId, {
    platform,
    adAccountId,
    from,
    to,
    includeToday,
  });
}

export async function adsSyncNowTool(
  deps: MarketingToolsDeps,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!deps.marketingAdsDashboardEnabled) {
    return { error: "Ads dashboard is disabled." };
  }
  const platform = asOneOf<MarketingAdPlatform>(args.platform, MARKETING_AD_PLATFORMS);
  const adAccountId =
    typeof args.adAccountId === "string" && args.adAccountId.trim()
      ? args.adAccountId.trim()
      : undefined;

  return syncSpaceAds(
    {
      prisma: deps.prisma,
      composio: deps.composio ?? (async () => undefined),
      schemaGuard: botAdsSchemaGuard,
    },
    spaceId,
    {
      trigger: "bot",
      platform,
      adAccountId,
    },
  );
}

export async function instagramEngagementRunTool(
  deps: MarketingToolsDeps,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!deps.instagramEngagementEnabled) {
    return { error: "Instagram engagement monitor is disabled." };
  }
  // Safe default: dryRun is true unless explicitly requested false.
  const dryRun = args.dryRun !== false;
  const maxPosts = typeof args.maxPosts === "number" ? args.maxPosts : undefined;
  const maxCommentsPerPost =
    typeof args.maxCommentsPerPost === "number" ? args.maxCommentsPerPost : undefined;
  const maxProfileLookups =
    typeof args.maxProfileLookups === "number" ? args.maxProfileLookups : undefined;

  return collectInstagramEngagement(
    {
      prisma: deps.prisma,
      composio: deps.composio ?? (async () => undefined),
      apifyToken: deps.apifyToken,
      monthlySpentUsdBeforeRun: (id, monthStart) =>
        getMonthlyInstagramEngagementSpendUsd(deps.prisma, id, monthStart),
      enabled: true,
      likesEnabled: Boolean(deps.instagramEngagementLikesEnabled),
    },
    spaceId,
    {
      dryRun,
      maxPosts,
      maxCommentsPerPost,
      maxProfileLookups,
    },
  );
}
