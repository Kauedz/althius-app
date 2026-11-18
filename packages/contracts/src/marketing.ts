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
