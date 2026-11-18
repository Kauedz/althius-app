import * as z from "zod";
import { Id } from "./ids.js";

export const MARKETING_CONNECTION_STATES = [
  "feature_off",
  "composio_off",
  "needs_platform_app",
  "disconnected",
  "connected_no_accounts",
  "syncing",
  "ok",
  "stale",
  "partial",
  "needs_reconnect",
  "rate_limited",
  "error",
  "api_url_not_public",
] as const;

export const MarketingConnectionStateSchema = z.enum(MARKETING_CONNECTION_STATES);
export type MarketingConnectionState = z.infer<typeof MarketingConnectionStateSchema>;

export const MARKETING_POST_PLATFORMS = ["instagram", "linkedin"] as const;
export const MarketingPostPlatformSchema = z.enum(MARKETING_POST_PLATFORMS);
export type MarketingPostPlatform = z.infer<typeof MarketingPostPlatformSchema>;

export const MARKETING_POST_FORMATS = ["post", "carousel", "story", "article"] as const;
export const MarketingPostFormatSchema = z.enum(MARKETING_POST_FORMATS);
export type MarketingPostFormat = z.infer<typeof MarketingPostFormatSchema>;

export const MARKETING_POST_STATUSES = [
  "draft",
  "proposed",
  "approved",
  "scheduled",
  "publishing",
  "published",
  "rejected",
  "failed",
  "uncertain",
  "missed",
] as const;
export const MarketingPostStatusSchema = z.enum(MARKETING_POST_STATUSES);
export type MarketingPostStatus = z.infer<typeof MarketingPostStatusSchema>;

export const MarketingFlagsSchema = z.object({
  marketingAdsDashboardEnabled: z.boolean().default(false),
  marketingPostsEnabled: z.boolean().default(false),
  marketingPostPublishingEnabled: z.boolean().default(false),
  instagramEngagementEnabled: z.boolean().default(false),
  instagramEngagementLikesEnabled: z.boolean().default(false),
});
export type MarketingFlags = z.infer<typeof MarketingFlagsSchema>;

export const DEFAULT_MARKETING_FLAGS: MarketingFlags = {
  marketingAdsDashboardEnabled: false,
  marketingPostsEnabled: false,
  marketingPostPublishingEnabled: false,
  instagramEngagementEnabled: false,
  instagramEngagementLikesEnabled: false,
};

export function anyMarketingFeatureEnabled(flags: MarketingFlags | undefined): boolean {
  if (!flags) return false;
  return (
    flags.marketingAdsDashboardEnabled ||
    flags.marketingPostsEnabled ||
    flags.instagramEngagementEnabled
  );
}

export const ContentAssetSchema = z.object({
  id: Id,
  postId: Id,
  artifactId: Id.nullable(),
  url: z.string().nullable(),
  mimeType: z.string(),
  order: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
});
export type ContentAsset = z.infer<typeof ContentAssetSchema>;

export const ContentPostSchema = z.object({
  id: Id,
  spaceId: Id,
  channelId: Id.nullable(),
  platform: MarketingPostPlatformSchema,
  format: MarketingPostFormatSchema,
  title: z.string().nullable(),
  caption: z.string(),
  hashtags: z.array(z.string()).default([]),
  status: MarketingPostStatusSchema,
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  externalPostId: z.string().nullable(),
  externalUrl: z.string().nullable(),
  approvedByUserId: Id.nullable(),
  approvedAt: z.string().nullable(),
  approvedHash: z.string().nullable(),
  proposedByBotId: Id.nullable(),
  proposedByBotName: z.string().nullable().optional(),
  lastError: z.string().nullable(),
  attempts: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  assets: z.array(ContentAssetSchema).default([]),
});
export type ContentPost = z.infer<typeof ContentPostSchema>;

export const MARKETING_CHANNEL_STATUSES = ["connected", "needs_reconnect", "disconnected"] as const;
export const MarketingChannelStatusSchema = z.enum(MARKETING_CHANNEL_STATUSES);
export type MarketingChannelStatus = z.infer<typeof MarketingChannelStatusSchema>;

export const MarketingChannelSchema = z.object({
  id: Id,
  spaceId: Id,
  platform: MarketingPostPlatformSchema,
  accountLabel: z.string(),
  externalAccountId: z.string().nullable(),
  connectionId: z.string().nullable(),
  status: MarketingChannelStatusSchema,
  dailyLimit: z.number().int().positive(),
  lastError: z.string().nullable(),
  lastVerifiedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MarketingChannel = z.infer<typeof MarketingChannelSchema>;

export const ConnectMarketingChannelInput = z.object({
  platform: MarketingPostPlatformSchema,
  accountLabel: z.string().trim().min(1).max(160),
  externalAccountId: z.string().trim().max(160).optional(),
  connectionId: z.string().trim().max(160).optional(),
  dailyLimit: z.number().int().min(1).max(50).optional(),
});
export type ConnectMarketingChannelInput = z.infer<typeof ConnectMarketingChannelInput>;

export const ContentAssetInputSchema = z.object({
  artifactId: Id.nullable().optional(),
  url: z.string().trim().url().max(2000).nullable().optional(),
  mimeType: z.string().trim().min(1).max(120).optional(),
  order: z.number().int().min(0).max(20).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});

export const CreateContentPostInput = z.object({
  channelId: Id.nullable().optional(),
  platform: MarketingPostPlatformSchema,
  format: MarketingPostFormatSchema.optional(),
  title: z.string().trim().max(200).nullable().optional(),
  caption: z.string().trim().min(1).max(5000),
  hashtags: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  status: z.enum(["draft", "proposed"]).optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
  assets: z.array(ContentAssetInputSchema).max(10).optional(),
});
export type CreateContentPostInput = z.infer<typeof CreateContentPostInput>;

export const UpdateContentPostInput = z.object({
  id: Id,
  channelId: Id.nullable().optional(),
  platform: MarketingPostPlatformSchema.optional(),
  format: MarketingPostFormatSchema.optional(),
  title: z.string().trim().max(200).nullable().optional(),
  caption: z.string().trim().min(1).max(5000).optional(),
  hashtags: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
  assets: z.array(ContentAssetInputSchema).max(10).optional(),
});
export type UpdateContentPostInput = z.infer<typeof UpdateContentPostInput>;

export const ListContentPostsInput = z.object({
  status: MarketingPostStatusSchema.optional(),
  platform: MarketingPostPlatformSchema.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export type ListContentPostsInput = z.infer<typeof ListContentPostsInput>;

export const ScheduleContentPostInput = z.object({
  id: Id,
  scheduledAt: z.string().datetime().nullable(),
});

export const MarkPostPublishedInput = z.object({
  id: Id,
  externalPostId: z.string().trim().max(200).optional(),
  externalUrl: z.string().trim().url().max(2000).optional(),
});

export const DuplicateContentPostInput = z.object({
  id: Id,
  platform: MarketingPostPlatformSchema.optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
});

export const MarketingStatusOutputSchema = z.object({
  flags: MarketingFlagsSchema,
  apiUrlPublic: z.boolean(),
  connections: z.object({
    ads: MarketingConnectionStateSchema,
    instagram: MarketingConnectionStateSchema,
    linkedin: MarketingConnectionStateSchema,
  }),
});
export type MarketingStatusOutput = z.infer<typeof MarketingStatusOutputSchema>;

export const MARKETING_AD_PLATFORMS = ["meta_ads", "google_ads", "linkedin_ads"] as const;
export const MarketingAdPlatformSchema = z.enum(MARKETING_AD_PLATFORMS);
export type MarketingAdPlatform = z.infer<typeof MarketingAdPlatformSchema>;

export const AdAccountSchema = z.object({
  id: Id,
  spaceId: Id,
  platform: MarketingAdPlatformSchema,
  externalAccountId: z.string(),
  name: z.string(),
  currency: z.string(),
  timezone: z.string(),
  status: MarketingChannelStatusSchema,
  selected: z.boolean(),
  connectionId: z.string().nullable(),
  lastSyncedAt: z.string().nullable(),
  lastError: z.string().nullable(),
});
export type AdAccount = z.infer<typeof AdAccountSchema>;

export const AdCurrencyTotalsSchema = z.object({
  currency: z.string(),
  spendMicros: z.string(),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  conversions: z.number().int().nonnegative(),
  leads: z.number().int().nonnegative(),
  ctr: z.number().nullable(),
  cpcMicros: z.string().nullable(),
  cplMicros: z.string().nullable(),
});
export type AdCurrencyTotals = z.infer<typeof AdCurrencyTotalsSchema>;

export const AdCampaignSummarySchema = z.object({
  id: Id,
  adAccountId: Id,
  adAccountName: z.string(),
  platform: MarketingAdPlatformSchema,
  externalCampaignId: z.string(),
  name: z.string(),
  status: z.string(),
  objective: z.string().nullable(),
  currency: z.string(),
  spendMicros: z.string(),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  conversions: z.number().int().nonnegative(),
  leads: z.number().int().nonnegative(),
  ctr: z.number().nullable(),
  cpcMicros: z.string().nullable(),
  cplMicros: z.string().nullable(),
});
export type AdCampaignSummary = z.infer<typeof AdCampaignSummarySchema>;

export const AdDailyPointSchema = z.object({
  date: z.string(),
  currency: z.string(),
  spendMicros: z.string(),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  conversions: z.number().int().nonnegative(),
  leads: z.number().int().nonnegative(),
});
export type AdDailyPoint = z.infer<typeof AdDailyPointSchema>;

export const ListAdOverviewInput = z.object({
  platform: MarketingAdPlatformSchema.optional(),
  adAccountId: Id.optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  includeToday: z.boolean().optional(),
});
export type ListAdOverviewInput = z.infer<typeof ListAdOverviewInput>;

export const AdOverviewOutputSchema = z.object({
  period: z.object({
    from: z.string(),
    to: z.string(),
    todayExcluded: z.boolean(),
  }),
  connectionState: MarketingConnectionStateSchema,
  /** Ad networks that cannot be connected until their own OAuth app is configured on the server. */
  appSetupNeeded: z.array(MarketingAdPlatformSchema).optional(),
  accounts: z.array(AdAccountSchema),
  totalsByCurrency: z.array(AdCurrencyTotalsSchema),
  campaigns: z.array(AdCampaignSummarySchema),
  daily: z.array(AdDailyPointSchema),
});
export type AdOverviewOutput = z.infer<typeof AdOverviewOutputSchema>;

export const SelectAdAccountInput = z.object({
  id: Id,
  selected: z.boolean(),
});

export const SyncAdsInput = z.object({
  adAccountId: Id.optional(),
  platform: MarketingAdPlatformSchema.optional(),
});
export type SyncAdsInput = z.infer<typeof SyncAdsInput>;

export const SyncAdsOutputSchema = z.object({
  syncedAccounts: z.number().int().nonnegative(),
  rowsUpserted: z.number().int().nonnegative(),
  rateLimited: z.boolean().default(false),
  errors: z.array(z.string()).default([]),
});
export type SyncAdsOutput = z.infer<typeof SyncAdsOutputSchema>;

export const InstagramEngagementMatchSchema = z.object({
  id: Id,
  accountId: Id,
  accountName: z.string(),
  accountDomain: z.string().nullable(),
  handle: z.string(),
  kind: z.enum(["comment", "like"]),
  postId: z.string(),
  postUrl: z.string().nullable(),
  commentText: z.string().nullable(),
  confidence: z.enum(["high", "medium", "low"]),
  matchReason: z.string().nullable(),
  occurredAt: z.string(),
});
export type InstagramEngagementMatch = z.infer<typeof InstagramEngagementMatchSchema>;

export const InstagramUnmatchedHandleSchema = z.object({
  handle: z.string(),
  lastKind: z.enum(["comment", "like"]),
  interactions: z.number().int().positive(),
  isBusinessAccount: z.boolean(),
  businessCategory: z.string().nullable(),
  externalUrl: z.string().nullable(),
  lastOccurredAt: z.string(),
});
export type InstagramUnmatchedHandle = z.infer<typeof InstagramUnmatchedHandleSchema>;

export const InstagramEngagementSummarySchema = z.object({
  matchedCompaniesCount: z.number().int().nonnegative(),
  totalEngagements: z.number().int().nonnegative(),
  unmatchedCount: z.number().int().nonnegative(),
  matched: z.array(InstagramEngagementMatchSchema),
});
export type InstagramEngagementSummary = z.infer<typeof InstagramEngagementSummarySchema>;

export const RunInstagramEngagementInput = z.object({
  dryRun: z.boolean().optional(),
  maxPosts: z.number().int().min(1).max(5).optional(),
  maxCommentsPerPost: z.number().int().min(1).max(200).optional(),
  maxProfileLookups: z.number().int().min(0).max(50).optional(),
});
export type RunInstagramEngagementInput = z.infer<typeof RunInstagramEngagementInput>;

export const RunInstagramEngagementOutputSchema = z.object({
  dryRun: z.boolean(),
  postsScanned: z.number().int().nonnegative(),
  interactionsSeen: z.number().int().nonnegative(),
  matchedCompanies: z.number().int().nonnegative(),
  signalsRecorded: z.number().int().nonnegative(),
  unmatchedRecorded: z.number().int().nonnegative(),
  profileLookupsUsed: z.number().int().nonnegative(),
  costCapReached: z.boolean(),
  estimatedCostUsd: z.number().nonnegative(),
  errors: z.array(z.string()).default([]),
});
export type RunInstagramEngagementOutput = z.infer<typeof RunInstagramEngagementOutputSchema>;

/**
 * Upload limits for post media, shared by the composer (pre-check) and the upload route.
 *
 * Instagram Graph API publishing: JPEG images up to 8 MB (PNG is converted to JPEG when published),
 * MP4/MOV videos up to 300 MB for Reels. LinkedIn: JPEG/PNG images and MP4 video. Uploads are one
 * in-memory request to our own API, so videos are capped lower than either platform allows.
 */
export const MARKETING_MEDIA_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MARKETING_MEDIA_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MARKETING_MEDIA_IMAGE_TYPES = ["image/jpeg", "image/png"] as const;
export const MARKETING_MEDIA_VIDEO_TYPES: Record<MarketingPostPlatform, readonly string[]> = {
  instagram: ["video/mp4", "video/quicktime"],
  linkedin: ["video/mp4"],
};
export const MARKETING_MEDIA_MAX_PER_POST = 10;
export const MARKETING_MEDIA_UPLOAD_PATH = "/api/marketing/media";

export type MarketingMediaKind = "image" | "video";

/** Guess a media type from the file name when the browser reports none. */
export function inferMarketingMediaType(name: string, reported: string): string {
  const type = reported.trim().toLowerCase();
  if (type) return type === "image/jpg" ? "image/jpeg" : type;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    mp4: "video/mp4",
    mov: "video/quicktime",
  };
  return byExt[ext] ?? "";
}

export type MarketingMediaCheck =
  | { ok: true; kind: MarketingMediaKind }
  | { ok: false; code: "type" | "empty" | "too_large_image" | "too_large_video" };

export function checkMarketingMedia(input: {
  platform: MarketingPostPlatform;
  mimeType: string;
  size: number;
}): MarketingMediaCheck {
  if (input.size <= 0) return { ok: false, code: "empty" };
  if ((MARKETING_MEDIA_IMAGE_TYPES as readonly string[]).includes(input.mimeType)) {
    return input.size > MARKETING_MEDIA_MAX_IMAGE_BYTES
      ? { ok: false, code: "too_large_image" }
      : { ok: true, kind: "image" };
  }
  if (MARKETING_MEDIA_VIDEO_TYPES[input.platform].includes(input.mimeType)) {
    return input.size > MARKETING_MEDIA_MAX_VIDEO_BYTES
      ? { ok: false, code: "too_large_video" }
      : { ok: true, kind: "video" };
  }
  return { ok: false, code: "type" };
}

export const MarketingMediaUploadResultSchema = z.object({
  artifactId: Id,
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  kind: z.enum(["image", "video"]),
});
export type MarketingMediaUploadResult = z.infer<typeof MarketingMediaUploadResultSchema>;
