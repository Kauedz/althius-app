import {
  AD_PLATFORM_TOOLKITS,
  ApifySettings,
  adPlatformsNeedingAppSetup,
  authConfigsFromEnv,
  collectInstagramEngagement,
  createComposioSchemaGuard,
  syncSpaceAds,
} from "@althius/adapters";
import type {
  CreateContentPostInput,
  MarketingAdPlatform,
  MarketingConnectionState,
} from "@althius/contracts";
import { MARKETING_AD_PLATFORMS } from "@althius/contracts";
import { isPublicApiUrl } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import {
  approveContentPost,
  createContentPost,
  deleteContentPost,
  disconnectMarketingChannel,
  duplicateContentPost,
  forgetInstagramHandle,
  getAdsOverview,
  getContentPost,
  getInstagramEngagementSummary,
  getMonthlyInstagramEngagementSpendUsd,
  listAdAccounts,
  listContentPosts,
  listInstagramUnmatchedHandles,
  listMarketingChannels,
  markContentPostPublished,
  rejectContentPost,
  selectAdAccount,
  toAdAccountDto,
  toContentPostDto,
  toMarketingChannelDto,
  updateContentPost,
  upsertMarketingChannel,
  verifyContentPostChannel,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

const adsSchemaGuard = createComposioSchemaGuard();
const ADS_TOOLKIT_SET = new Set(
  MARKETING_AD_PLATFORMS.flatMap((platform) => AD_PLATFORM_TOOLKITS[platform]),
);

function refuseMarketing(error: string): ORPCError<"BAD_REQUEST", unknown> {
  return new ORPCError("BAD_REQUEST", { message: error });
}

type AssetInput = NonNullable<CreateContentPostInput["assets"]>;

/**
 * Uploaded media is referenced by artifact id. The id must belong to this Space, and the stored
 * media type wins over whatever the client sent, so a video is never signed as an image.
 */
async function verifiedAssets(
  prisma: Pick<PrismaClient, "artifact">,
  spaceId: string,
  assets: AssetInput | undefined,
): Promise<AssetInput | undefined> {
  if (!assets) return assets;
  const ids = [...new Set(assets.flatMap((a) => (a.artifactId ? [a.artifactId] : [])))];
  if (ids.length === 0) return assets;
  const rows = await prisma.artifact.findMany({
    where: { id: { in: ids }, spaceId },
    select: { id: true, mimeType: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row.mimeType]));
  if (byId.size !== ids.length) throw refuseMarketing("Media file not found.");
  return assets.map((asset) =>
    asset.artifactId ? { ...asset, mimeType: byId.get(asset.artifactId) ?? asset.mimeType } : asset,
  );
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

/**
 * The overall ads state. A network that needs its own OAuth app configured never blocks the
 * others, so that is reported per network (`appSetupNeeded`), not here.
 */
function adsConnectionState(input: {
  enabled: boolean;
  composioConfigured: boolean;
  accounts: Array<{ status: string }>;
  hasConnectedProvider: boolean;
}): MarketingConnectionState {
  if (!input.enabled) return "feature_off";
  if (!input.composioConfigured) return "composio_off";
  if (input.accounts.some((acc) => acc.status === "needs_reconnect")) return "needs_reconnect";
  if (input.accounts.length > 0) return "ok";
  if (input.hasConnectedProvider) return "connected_no_accounts";
  return "disconnected";
}

export function marketingRoutes(ctx: RouterContext) {
  const {
    deps,
    marketingAnyEnabled,
    marketingAdsEnabled,
    marketingPostsEnabled,
    instagramEngagementEnabled,
  } = ctx;
  const apiUrl = () => deps.env.apiUrl ?? deps.env.webOrigin;

  async function resolveComposio() {
    if (deps.composio) return deps.composio;
    return (
      (await deps.integrationSettings?.resolve("composio").catch(() => undefined)) ?? undefined
    );
  }

  async function isComposioConfigured(): Promise<boolean> {
    if (deps.composio || deps.env.composioApiKey) return true;
    return (await deps.integrationSettings?.configured("composio").catch(() => false)) ?? false;
  }

  async function computeAdsConnection(spaceId: string): Promise<{
    state: MarketingConnectionState;
    appSetupNeeded: MarketingAdPlatform[];
  }> {
    if (deps.env.marketingAdsDashboardEnabled !== true) {
      return { state: "feature_off", appSetupNeeded: [] };
    }
    const [composioConfigured, accounts, connectedRows] = await Promise.all([
      isComposioConfigured(),
      listAdAccounts(deps.prisma, spaceId),
      deps.prisma.connection.findMany({
        where: {
          spaceId,
          connectorId: "composio",
          provider: { in: [...ADS_TOOLKIT_SET] },
          status: "connected",
        },
        select: { provider: true },
      }),
    ]);
    return {
      state: adsConnectionState({
        enabled: true,
        composioConfigured,
        accounts,
        hasConnectedProvider: connectedRows.length > 0,
      }),
      appSetupNeeded: adPlatformsNeedingAppSetup({
        authConfigs: authConfigsFromEnv(process.env),
        connectedProviders: connectedRows.map((row) => row.provider),
      }),
    };
  }

  async function computeAdsConnectionState(spaceId: string): Promise<MarketingConnectionState> {
    return (await computeAdsConnection(spaceId)).state;
  }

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
        const [channels, composioConfigured, adsState] = await Promise.all([
          flags.marketingPostsEnabled
            ? listMarketingChannels(deps.prisma, context.actor.spaceId)
            : Promise.resolve([]),
          isComposioConfigured(),
          computeAdsConnectionState(context.actor.spaceId),
        ]);
        return {
          flags,
          apiUrlPublic: isPublicApiUrl(apiUrl()),
          connections: {
            ads: adsState,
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
          const assets = await verifiedAssets(deps.prisma, context.actor.spaceId, input.assets);
          const result = await createContentPost(
            deps.prisma,
            context.actor.spaceId,
            { userId: context.actor.userId },
            assets ? { ...input, assets } : input,
          );
          if (!result.ok) throw refuseMarketing(result.error);
          return toContentPostDto(result.value);
        }),
        update: marketingPostsEnabled.marketing.posts.update.handler(async ({ context, input }) => {
          const assets = await verifiedAssets(deps.prisma, context.actor.spaceId, input.assets);
          const result = await updateContentPost(deps.prisma, context.actor.spaceId, {
            ...input,
            ...(assets ? { assets } : {}),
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
        remove: marketingPostsEnabled.marketing.posts.remove.handler(async ({ context, input }) => {
          const result = await deleteContentPost(deps.prisma, context.actor.spaceId, input);
          if (!result.ok) throw refuseMarketing(result.error);
          return result.value;
        }),
      },
      ads: {
        accounts: {
          list: marketingAdsEnabled.marketing.ads.accounts.list.handler(async ({ context }) => {
            const rows = await listAdAccounts(deps.prisma, context.actor.spaceId);
            return rows.map(toAdAccountDto);
          }),
          select: marketingAdsEnabled.marketing.ads.accounts.select.handler(
            async ({ context, input }) => {
              const updated = await selectAdAccount(
                deps.prisma,
                context.actor.spaceId,
                input.id,
                input.selected,
              );
              if (!updated) throw new ORPCError("NOT_FOUND", { message: "Ad account not found." });
              return toAdAccountDto(updated);
            },
          ),
        },
        overview: marketingAdsEnabled.marketing.ads.overview.handler(async ({ context, input }) => {
          const { state: connectionState, appSetupNeeded } = await computeAdsConnection(
            context.actor.spaceId,
          );
          const overview = await getAdsOverview(deps.prisma, context.actor.spaceId, {
            ...(input ?? {}),
            connectionState,
          });
          return { ...overview, appSetupNeeded };
        }),
        sync: marketingAdsEnabled.marketing.ads.sync.handler(async ({ context, input }) => {
          const result = await syncSpaceAds(
            {
              prisma: deps.prisma,
              composio: resolveComposio,
              schemaGuard: adsSchemaGuard,
            },
            context.actor.spaceId,
            {
              trigger: "manual",
              ...(input?.adAccountId ? { adAccountId: input.adAccountId } : {}),
              ...(input?.platform ? { platform: input.platform } : {}),
            },
          );
          if (
            result.rateLimited &&
            result.syncedAccounts === 0 &&
            result.errors.some((err) => err.includes("once per hour"))
          ) {
            throw new ORPCError("TOO_MANY_REQUESTS", {
              message: result.errors[0] ?? "Ads sync limited to once per hour per account.",
            });
          }
          return result;
        }),
      },
      engagement: {
        summary: instagramEngagementEnabled.marketing.engagement.summary.handler(
          async ({ context }) => getInstagramEngagementSummary(deps.prisma, context.actor.spaceId),
        ),
        unmatched: {
          list: instagramEngagementEnabled.marketing.engagement.unmatched.list.handler(
            async ({ context }) =>
              listInstagramUnmatchedHandles(deps.prisma, context.actor.spaceId),
          ),
        },
        forget: instagramEngagementEnabled.marketing.engagement.forget.handler(
          async ({ context, input }) => {
            const deleted = await forgetInstagramHandle(
              deps.prisma,
              context.actor.spaceId,
              input.handle,
            );
            return { deleted };
          },
        ),
        run: instagramEngagementEnabled.marketing.engagement.run.handler(
          async ({ context, input }) =>
            collectInstagramEngagement(
              {
                prisma: deps.prisma,
                composio: resolveComposio,
                apifyToken: () => new ApifySettings(deps.prisma, deps.secrets).resolve(),
                monthlySpentUsdBeforeRun: (id, monthStart) =>
                  getMonthlyInstagramEngagementSpendUsd(deps.prisma, id, monthStart),
                enabled: deps.env.instagramEngagementEnabled === true,
                likesEnabled: deps.env.instagramEngagementLikesEnabled === true,
              },
              context.actor.spaceId,
              input ?? {},
            ),
        ),
      },
    },
  };
}
