import { authConfigsFromEnv } from "@althius/adapters";
import type { PrismaClient } from "@althius/db";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "../router.js";

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "owner@example.com",
  isDeploymentOwner: false,
};

function mockDeps(
  overrides: {
    marketingPostsEnabled?: boolean;
    marketingAdsDashboardEnabled?: boolean;
    composioApiKey?: string;
    connectedProviders?: string[];
    apiUrl?: string;
    channelStatus?: string;
    adAccounts?: Array<{
      id: string;
      spaceId: string;
      platform: string;
      externalAccountId: string;
      name: string;
      currency: string;
      timezone: string;
      status: string;
      selected: boolean;
      connectionId: string | null;
      lastSyncedAt: Date | null;
      lastError: string | null;
    }>;
    recentSyncAt?: Date | null;
    instagramEngagementEnabled?: boolean;
    instagramEngagementLikesEnabled?: boolean;
  } = {},
) {
  const now = new Date("2026-11-18T12:00:00.000Z");
  const adAccounts = [...(overrides.adAccounts ?? [])];
  let channel = {
    id: "ch-1",
    spaceId: "space-1",
    platform: "instagram",
    accountLabel: "@acme",
    externalAccountId: "ig-1",
    connectionId: "conn-1",
    status: overrides.channelStatus ?? "connected",
    dailyLimit: 5,
    lastError: null,
    lastVerifiedAt: now,
    createdByUserId: "user-1",
    createdAt: now,
    updatedAt: now,
  };
  let post = {
    id: "post-1",
    spaceId: "space-1",
    channelId: "ch-1",
    platform: "instagram",
    format: "post",
    title: "Launch",
    caption: "Hello B2B world",
    hashtags: ["#althius"],
    status: "draft",
    scheduledAt: null as Date | null,
    publishedAt: null as Date | null,
    externalPostId: null as string | null,
    externalUrl: null as string | null,
    approvedByUserId: null as string | null,
    approvedAt: null as Date | null,
    approvedHash: null as string | null,
    proposedByBotId: null as string | null,
    lastError: null as string | null,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    assets: [] as Array<{
      id: string;
      postId: string;
      artifactId: string | null;
      url: string | null;
      mimeType: string;
      order: number;
      width: number | null;
      height: number | null;
    }>,
  };

  const prisma = {
    marketingChannel: {
      findMany: vi.fn(async () => [channel]),
      findFirst: vi.fn(async () => channel),
      upsert: vi.fn(async () => channel),
      updateMany: vi.fn(async ({ data }: { data: Partial<typeof channel> }) => {
        channel = { ...channel, ...data };
        return { count: 1 };
      }),
    },
    contentPost: {
      findMany: vi.fn(async () => [post]),
      findFirst: vi.fn(async () => post),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>), assets: [] };
        return post;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>) };
        return post;
      }),
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>) };
        return { count: 1 };
      }),
    },
    contentAsset: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
    connection: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () =>
        (overrides.connectedProviders ?? []).map((provider) => ({ provider })),
      ),
    },
    adAccount: {
      findMany: vi.fn(async () => adAccounts),
      findFirst: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          adAccounts.find((a) => a.id === where.id) ?? null,
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: { selected?: boolean } }) => {
          const found = adAccounts.find((a) => a.id === where.id);
          if (!found) throw new Error("not found");
          Object.assign(found, data);
          return found;
        },
      ),
    },
    adCampaign: {},
    adMetricDaily: { findMany: vi.fn(async () => []) },
    adSyncRun: {
      findFirst: vi.fn(async () =>
        overrides.recentSyncAt ? { startedAt: overrides.recentSyncAt } : null,
      ),
    },
    instagramEngagement: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    instagramProfileCache: {
      findMany: vi.fn(async () => []),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    targetContactHandle: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  } as unknown as PrismaClient;

  return {
    prisma,
    env: {
      marketingPostsEnabled: overrides.marketingPostsEnabled ?? false,
      marketingAdsDashboardEnabled: overrides.marketingAdsDashboardEnabled ?? false,
      instagramEngagementEnabled: overrides.instagramEngagementEnabled ?? false,
      instagramEngagementLikesEnabled: overrides.instagramEngagementLikesEnabled ?? false,
      composioApiKey: overrides.composioApiKey,
      apiUrl: overrides.apiUrl ?? "https://app.althius.com.br",
      agentRuntime: "mock",
      defaultProvider: "anthropic",
      defaultModel: "claude",
      webOrigin: "http://localhost:5173",
    },
  } as unknown as RouterDeps;
}

describe("marketing routes", () => {
  it("returns NOT_FOUND across marketing endpoints when flags are off", async () => {
    const router = createRouter(mockDeps({ marketingPostsEnabled: false }));
    await expect(
      call(router.marketing.status, undefined, { context: { actor } }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      call(router.marketing.posts.list, undefined, { context: { actor } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("supports status, post approval, and schedule updates when MARKETING_POSTS_ENABLED=true", async () => {
    const router = createRouter(mockDeps({ marketingPostsEnabled: true }));
    const status = await call(router.marketing.status, undefined, { context: { actor } });
    expect(status.apiUrlPublic).toBe(true);
    expect(status.connections.instagram).toBe("ok");

    const approved = await call(
      router.marketing.posts.approve,
      { id: "post-1" },
      { context: { actor } },
    );
    expect(approved.status).toBe("approved");
    expect(approved.approvedHash).toBeTruthy();

    const rescheduled = await call(
      router.marketing.posts.schedule,
      { id: "post-1", scheduledAt: "2026-11-22T15:00:00.000Z" },
      { context: { actor } },
    );
    expect(rescheduled.approvedHash).toBe(approved.approvedHash);
    expect(rescheduled.status).toBe("approved");
  });

  it("parses generic COMPOSIO_AUTH_CONFIG_<TOOLKIT> variables without provider hardcoding", () => {
    expect(
      authConfigsFromEnv({
        COMPOSIO_AUTH_CONFIG_GOOGLEADS: "ac_gads_123",
        COMPOSIO_AUTH_CONFIG_LINKEDIN_ADS: "ac_li_456",
        COMPOSIO_AUTH_CONFIG_EMPTY: "   ",
        OTHER_VAR: "ignored",
      }),
    ).toEqual({
      googleads: "ac_gads_123",
      linkedin_ads: "ac_li_456",
    });
  });

  it("gates marketing.ads.* behind MARKETING_ADS_DASHBOARD_ENABLED and serves read-only ads endpoints", async () => {
    const offRouter = createRouter(mockDeps({ marketingAdsDashboardEnabled: false }));
    await expect(
      call(offRouter.marketing.ads.overview, undefined, { context: { actor } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const noAuthRouter = createRouter(
      mockDeps({ marketingAdsDashboardEnabled: true, composioApiKey: "composio-key" }),
    );
    const noAuthStatus = await call(noAuthRouter.marketing.status, undefined, {
      context: { actor },
    });
    // No OAuth app configured must not block the whole dashboard: it is reported per network.
    expect(noAuthStatus.connections.ads).toBe("disconnected");
    const noAuthOverview = await call(noAuthRouter.marketing.ads.overview, undefined, {
      context: { actor },
    });
    expect(noAuthOverview.connectionState).toBe("disconnected");
    // Google Ads connects without an app of our own; Meta Ads and LinkedIn Ads need one.
    expect(noAuthOverview.appSetupNeeded).toEqual(["meta_ads", "linkedin_ads"]);

    const now = new Date();
    const okRouter = createRouter(
      mockDeps({
        marketingAdsDashboardEnabled: true,
        composioApiKey: "composio-key",
        adAccounts: [
          {
            id: "ad-acc-1",
            spaceId: "space-1",
            platform: "meta_ads",
            externalAccountId: "act_1",
            name: "Conta BR",
            currency: "BRL",
            timezone: "America/Sao_Paulo",
            status: "connected",
            selected: true,
            connectionId: "conn-1",
            lastSyncedAt: now,
            lastError: null,
          },
        ],
      }),
    );
    const overview = await call(okRouter.marketing.ads.overview, undefined, { context: { actor } });
    expect(overview.connectionState).toBe("ok");
    expect(overview.period.todayExcluded).toBe(true);
    expect(overview.accounts).toHaveLength(1);

    const toggled = await call(
      okRouter.marketing.ads.accounts.select,
      { id: "ad-acc-1", selected: false },
      { context: { actor } },
    );
    expect(toggled.selected).toBe(false);
  });

  it("needs an OAuth app only for LinkedIn Ads once Meta Ads is configured or connected", async () => {
    vi.stubEnv("COMPOSIO_AUTH_CONFIG_METAADS", "ac_meta_1");
    try {
      const configured = createRouter(
        mockDeps({ marketingAdsDashboardEnabled: true, composioApiKey: "composio-key" }),
      );
      const overview = await call(configured.marketing.ads.overview, undefined, {
        context: { actor },
      });
      expect(overview.appSetupNeeded).toEqual(["linkedin_ads"]);
    } finally {
      vi.unstubAllEnvs();
    }

    const connected = createRouter(
      mockDeps({
        marketingAdsDashboardEnabled: true,
        composioApiKey: "composio-key",
        connectedProviders: ["googleads", "metaads"],
      }),
    );
    const overview = await call(connected.marketing.ads.overview, undefined, {
      context: { actor },
    });
    expect(overview.connectionState).toBe("connected_no_accounts");
    expect(overview.appSetupNeeded).toEqual(["linkedin_ads"]);
  });

  it("gates marketing.engagement.* behind INSTAGRAM_ENGAGEMENT_ENABLED and supports forget", async () => {
    const offRouter = createRouter(mockDeps({ instagramEngagementEnabled: false }));
    await expect(
      call(offRouter.marketing.engagement.summary, undefined, { context: { actor } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const onRouter = createRouter(mockDeps({ instagramEngagementEnabled: true }));
    const summary = await call(onRouter.marketing.engagement.summary, undefined, {
      context: { actor },
    });
    expect(summary.matchedCompaniesCount).toBe(0);

    const forgot = await call(
      onRouter.marketing.engagement.forget,
      { handle: "@Fulano" },
      { context: { actor } },
    );
    expect(forgot.deleted).toBe(true);
  });
});
