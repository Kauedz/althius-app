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
