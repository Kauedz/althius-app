import type { MarketingConnectionState } from "@althius/contracts";
import { isPublicApiUrl } from "@althius/core";
import {
  approveContentPost,
  createContentPost,
  disconnectMarketingChannel,
  duplicateContentPost,
  getContentPost,
  listContentPosts,
  listMarketingChannels,
  markContentPostPublished,
  rejectContentPost,
  toContentPostDto,
  toMarketingChannelDto,
  updateContentPost,
  upsertMarketingChannel,
  verifyContentPostChannel,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

function refuseMarketing(error: string): ORPCError<"BAD_REQUEST", unknown> {
  return new ORPCError("BAD_REQUEST", { message: error });
}

function channelConnectionState(
  enabled: boolean,
  composioConfigured: boolean,
  channels: Array<{ platform: string; status: string }>,
  platform: "instagram" | "linkedin",
): MarketingConnectionState {
  if (!enabled) return "feature_off";
  const match = channels.find((c) => c.platform === platform);
  if (!match) return composioConfigured ? "disconnected" : "composio_off";
  if (match.status === "needs_reconnect") return "needs_reconnect";
  if (match.status === "disconnected") return "disconnected";
  return "ok";
}

export function marketingRoutes(ctx: RouterContext) {
  const { deps, marketingAnyEnabled, marketingPostsEnabled } = ctx;
  const apiUrl = () => deps.env.apiUrl ?? deps.env.webOrigin;

  return {
    marketing: {
      status: marketingAnyEnabled.marketing.status.handler(async ({ context }) => {
        const flags = {
          marketingAdsDashboardEnabled: deps.env.marketingAdsDashboardEnabled === true,
          marketingPostsEnabled: deps.env.marketingPostsEnabled === true,
          marketingPostPublishingEnabled: deps.env.marketingPostPublishingEnabled === true,
          instagramEngagementEnabled: deps.env.instagramEngagementEnabled === true,
          instagramEngagementLikesEnabled: deps.env.instagramEngagementLikesEnabled === true,
        };
        const channels = flags.marketingPostsEnabled
          ? await listMarketingChannels(deps.prisma, context.actor.spaceId)
          : [];
        const composioConfigured = true;
        return {
          flags,
          apiUrlPublic: isPublicApiUrl(apiUrl()),
          connections: {
            ads: flags.marketingAdsDashboardEnabled ? "disconnected" : "feature_off",
            instagram: channelConnectionState(
              flags.marketingPostsEnabled,
              composioConfigured,
              channels,
              "instagram",
            ),
            linkedin: channelConnectionState(
              flags.marketingPostsEnabled,
              composioConfigured,
              channels,
              "linkedin",
            ),
          },
        };
      }),
      channels: {
        list: marketingPostsEnabled.marketing.channels.list.handler(async ({ context }) => {
          const rows = await listMarketingChannels(deps.prisma, context.actor.spaceId);
          return rows.map(toMarketingChannelDto);
        }),
        connect: marketingPostsEnabled.marketing.channels.connect.handler(
          async ({ context, input }) => {
            const row = await upsertMarketingChannel(
              deps.prisma,
              context.actor.spaceId,
              context.actor.userId,
              input,
            );
            return toMarketingChannelDto(row);
          },
        ),
        disconnect: marketingPostsEnabled.marketing.channels.disconnect.handler(
          async ({ context, input }) => {
            const result = await disconnectMarketingChannel(
              deps.prisma,
              context.actor.spaceId,
              input.id,
            );
            if (!result.ok) throw refuseMarketing(result.error);
            return toMarketingChannelDto(result.value);
          },
        ),
      },
      posts: {
        list: marketingPostsEnabled.marketing.posts.list.handler(async ({ context, input }) => {
          const rows = await listContentPosts(deps.prisma, context.actor.spaceId, input ?? {});
          return rows.map(toContentPostDto);
        }),
        get: marketingPostsEnabled.marketing.posts.get.handler(async ({ context, input }) => {
          const row = await getContentPost(deps.prisma, context.actor.spaceId, input.id);
          if (!row) throw refuseMarketing("Post not found.");
          return toContentPostDto(row);
        }),
        create: marketingPostsEnabled.marketing.posts.create.handler(async ({ context, input }) => {
          const result = await createContentPost(
            deps.prisma,
            context.actor.spaceId,
            { userId: context.actor.userId },
            input,
          );
          if (!result.ok) throw refuseMarketing(result.error);
          return toContentPostDto(result.value);
        }),
        update: marketingPostsEnabled.marketing.posts.update.handler(async ({ context, input }) => {
          const result = await updateContentPost(deps.prisma, context.actor.spaceId, {
            ...input,
            isBot: false,
          });
          if (!result.ok) throw refuseMarketing(result.error);
          return toContentPostDto(result.value);
        }),
        approve: marketingPostsEnabled.marketing.posts.approve.handler(
          async ({ context, input }) => {
            const result = await approveContentPost(deps.prisma, context.actor.spaceId, {
              id: input.id,
              userId: context.actor.userId,
              apiUrl: apiUrl(),
              isBot: false,
            });
            if (!result.ok) throw refuseMarketing(result.error);
            return toContentPostDto(result.value);
          },
        ),
        reject: marketingPostsEnabled.marketing.posts.reject.handler(async ({ context, input }) => {
          const result = await rejectContentPost(deps.prisma, context.actor.spaceId, input);
          if (!result.ok) throw refuseMarketing(result.error);
          return toContentPostDto(result.value);
        }),
        schedule: marketingPostsEnabled.marketing.posts.schedule.handler(
          async ({ context, input }) => {
            const result = await updateContentPost(deps.prisma, context.actor.spaceId, {
              id: input.id,
              scheduledAt: input.scheduledAt,
              isBot: false,
            });
            if (!result.ok) throw refuseMarketing(result.error);
            return toContentPostDto(result.value);
          },
        ),
        markPublished: marketingPostsEnabled.marketing.posts.markPublished.handler(
          async ({ context, input }) => {
            const result = await markContentPostPublished(
              deps.prisma,
              context.actor.spaceId,
              input,
            );
            if (!result.ok) throw refuseMarketing(result.error);
            return toContentPostDto(result.value);
          },
        ),
        duplicate: marketingPostsEnabled.marketing.posts.duplicate.handler(
          async ({ context, input }) => {
            const result = await duplicateContentPost(
              deps.prisma,
              context.actor.spaceId,
              context.actor.userId,
              input,
            );
            if (!result.ok) throw refuseMarketing(result.error);
            return toContentPostDto(result.value);
          },
        ),
        verify: marketingPostsEnabled.marketing.posts.verify.handler(async ({ context, input }) => {
          const result = await verifyContentPostChannel(
            deps.prisma,
            context.actor.spaceId,
            input.id,
          );
          if (!result.ok) throw refuseMarketing(result.error);
          return toContentPostDto(result.value);
        }),
      },
    },
  };
}
