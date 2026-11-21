// @vitest-environment jsdom

import type { AdOverviewOutput, ContentPost, MarketingFlags } from "@althius/contracts";
import { DEFAULT_MARKETING_FLAGS } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  flags: {
    marketingAdsDashboardEnabled: false,
    marketingPostsEnabled: false,
    marketingPostPublishingEnabled: false,
    instagramEngagementEnabled: false,
    instagramEngagementLikesEnabled: false,
  } as MarketingFlags,
  listeners: new Set<() => void>(),
  posts: [] as ContentPost[],
  createPost: vi.fn(),
  approvePost: vi.fn(),
  rejectPost: vi.fn(),
  updatePost: vi.fn(),
  duplicatePost: vi.fn(),
  verifyPost: vi.fn(),
  adsOverview: {
    period: { from: "2027-01-01", to: "2027-01-30", todayExcluded: true },
    connectionState: "ok",
    accounts: [],
    totalsByCurrency: [],
    campaigns: [],
    daily: [],
  } as AdOverviewOutput,
  engagementSummary: {
    matchedCompaniesCount: 1,
    totalEngagements: 1,
    unmatchedCount: 1,
    matched: [
      {
        id: "eng-1",
        accountId: "acc-1",
        accountName: "Acme Tecnologia",
        accountDomain: "acme.com.br",
        handle: "acme.br",
        kind: "comment" as const,
        postId: "p1",
        postUrl: "https://instagram.com/p/1",
        commentText: "Excelente!",
        confidence: "high" as const,
        matchReason: "bio_domain",
        occurredAt: "2027-01-10T10:00:00.000Z",
      },
    ],
  },
  unmatchedHandles: [
    {
      handle: "joao.pessoal",
      lastKind: "comment" as const,
      interactions: 2,
      isBusinessAccount: false,
      businessCategory: null,
      externalUrl: null,
      lastOccurredAt: "2027-01-10T10:05:00.000Z",
    },
  ],
  forgetHandle: vi.fn(async () => true),
  connectPlatform: vi.fn(),
  syncNow: vi.fn(),
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../../lib/bootstrap", () => ({
  getMarketingFlags: () => hoisted.flags,
  subscribeMarketingFlags: (fn: () => void) => {
    hoisted.listeners.add(fn);
    return () => hoisted.listeners.delete(fn);
  },
}));

vi.mock("../../lib/marketing/use-marketing-calendar", () => ({
  useMarketingStatus: () => ({
    status: {
      flags: hoisted.flags,
      apiUrlPublic: true,
      connections: { ads: "disconnected", instagram: "connected", linkedin: "disconnected" },
    },
    loading: false,
    error: false,
  }),
  useMarketingChannels: () => ({
    channels: [
      {
        id: "ch-ig",
        spaceId: "space-1",
        platform: "instagram",
        accountLabel: "@althius",
        externalAccountId: "ig_1",
        connectionId: "conn-ig",
        status: "connected",
        dailyLimit: 5,
        lastError: null,
        lastVerifiedAt: null,
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      },
    ],
    loading: false,
    error: false,
    connectWithComposio: vi.fn(async () => "connected" as const),
    connectManual: vi.fn(),
    disconnect: vi.fn(),
  }),
  useMarketingPosts: () => ({
    posts: hoisted.posts,
    loading: false,
    error: false,
    createPost: hoisted.createPost,
    updatePost: hoisted.updatePost,
    approvePost: hoisted.approvePost,
    rejectPost: hoisted.rejectPost,
    schedulePost: vi.fn(),
    duplicatePost: hoisted.duplicatePost,
    verifyPost: hoisted.verifyPost,
    busy: false,
  }),
}));

vi.mock("../../lib/rpc", () => ({
  rpc: {
    bots: { list: vi.fn(async () => [{ id: "bot-1", archivedAt: null }]) },
    threads: { send: vi.fn(async () => ({})) },
  },
}));

vi.mock("../../lib/marketing/use-marketing-ads", () => ({
  useMarketingAds: () => ({
    overview: hoisted.adsOverview,
    loading: false,
    error: false,
    syncing: false,
    syncError: null,
    selectAccount: vi.fn(),
    syncNow: hoisted.syncNow,
    connectPlatform: hoisted.connectPlatform,
  }),
}));

vi.mock("../../lib/marketing/use-marketing-engagement", () => ({
  useMarketingEngagement: () => ({
    summary: hoisted.engagementSummary,
    unmatched: hoisted.unmatchedHandles,
    loading: false,
    error: false,
    running: false,
    lastRun: null,
    runCollect: vi.fn(),
    forgetHandle: hoisted.forgetHandle,
    refresh: vi.fn(),
  }),
}));

import { MarketingPage } from "./marketing-page";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  hoisted.flags = { ...DEFAULT_MARKETING_FLAGS };
  hoisted.posts = [];
  hoisted.connectPlatform.mockReset().mockResolvedValue("connected");
  hoisted.syncNow.mockReset().mockResolvedValue({});
  hoisted.createPost.mockReset().mockResolvedValue({
    id: "post-new",
    spaceId: "space-1",
    channelId: "ch-ig",
    platform: "instagram",
    format: "post",
    title: "Novo",
    caption: "Texto",
    hashtags: [],
    status: "draft",
    scheduledAt: null,
    publishedAt: null,
    externalPostId: null,
    externalUrl: null,
    approvedByUserId: null,
    approvedAt: null,
    approvedHash: null,
    proposedByBotId: null,
    lastError: null,
    attempts: 0,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    assets: [],
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MarketingPage", () => {
  it("renders nothing when all marketing flags are off", async () => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).toBe("");
  });

  it("renders only the Calendar tab when only marketingPostsEnabled is true", async () => {
    hoisted.flags = { ...DEFAULT_MARKETING_FLAGS, marketingPostsEnabled: true };
    const nowIso = new Date().toISOString();
    hoisted.posts = [
      {
        id: "post-1",
        spaceId: "space-1",
        channelId: "ch-ig",
        platform: "instagram",
        format: "post",
        title: "Case B2B",
        caption: "Como prospectar empresas",
        hashtags: ["#b2b"],
        status: "proposed",
        scheduledAt: nowIso,
        publishedAt: null,
        externalPostId: null,
        externalUrl: null,
        approvedByUserId: null,
        approvedAt: null,
        approvedHash: null,
        proposedByBotId: "bot-1",
        proposedByBotName: "Vera",
        lastError: null,
        attempts: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        assets: [],
      },
    ];

    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual(["Calendar"]);
    expect(container.textContent).toContain("@althius");
    expect(container.textContent).toContain("Case B2B");
    expect(container.textContent).toContain("Proposed");
  });

  it("renders separate currency KPIs and read-only campaigns when marketingAdsDashboardEnabled is true", async () => {
    hoisted.flags = { ...DEFAULT_MARKETING_FLAGS, marketingAdsDashboardEnabled: true };
    hoisted.adsOverview = {
      period: { from: "2027-01-01", to: "2027-01-10", todayExcluded: true },
      connectionState: "ok",
      accounts: [
        {
          id: "acc-1",
          spaceId: "space-1",
          platform: "meta_ads",
          externalAccountId: "act_1",
          name: "Meta BR",
          currency: "BRL",
          timezone: "America/Sao_Paulo",
          status: "connected",
          selected: true,
          connectionId: null,
          lastSyncedAt: null,
          lastError: null,
        },
      ],
      totalsByCurrency: [
        {
          currency: "BRL",
          spendMicros: "150000000",
          impressions: 2000,
          clicks: 40,
          conversions: 4,
          leads: 4,
          ctr: 0.02,
          cpcMicros: "3750000",
          cplMicros: "37500000",
        },
        {
          currency: "USD",
          spendMicros: "50000000",
          impressions: 1000,
          clicks: 10,
          conversions: 0,
          leads: 0,
          ctr: 0.01,
          cpcMicros: "5000000",
          cplMicros: null,
        },
      ],
      campaigns: [
        {
          id: "cmp-1",
          adAccountId: "acc-1",
          adAccountName: "Meta BR",
          platform: "meta_ads",
          externalCampaignId: "c1",
          name: "Search Outbound B2B",
          status: "active",
          objective: "LEADS",
          currency: "BRL",
          spendMicros: "150000000",
          impressions: 2000,
          clicks: 40,
          conversions: 4,
          leads: 4,
          ctr: 0.02,
          cpcMicros: "3750000",
          cplMicros: "37500000",
        },
      ],
      daily: [],
    };

    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual(["Campaigns"]);
    expect(container.textContent).toContain("Spend (BRL)");
    expect(container.textContent).toContain("Spend (USD)");
    expect(container.textContent).toContain("Search Outbound B2B");
    expect(container.textContent).not.toContain("Pause campaign");
    expect(container.textContent).not.toContain("Edit budget");
  });

  it("shows the LinkedIn OAuth notice only after LinkedIn is clicked, and imports accounts after a connect", async () => {
    hoisted.flags = { ...DEFAULT_MARKETING_FLAGS, marketingAdsDashboardEnabled: true };
    hoisted.adsOverview = {
      period: { from: "2027-01-01", to: "2027-01-10", todayExcluded: true },
      connectionState: "disconnected",
      appSetupNeeded: ["linkedin_ads"],
      accounts: [],
      totalsByCurrency: [],
      campaigns: [],
      daily: [],
    };

    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );

    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((btn) => btn.textContent === label);
    // No permanent OAuth warning: Meta and Google connect through the configured provider.
    expect(container.textContent).not.toContain("needs an OAuth app");
    expect(button("LinkedIn Ads")?.disabled).toBe(false);
    expect(button("Meta Ads")?.disabled).toBe(false);
    expect(button("Google Ads")?.disabled).toBe(false);
    expect(container.textContent).not.toMatch(/composio/i);

    await act(async () => {
      button("LinkedIn Ads")?.click();
    });
    expect(container.textContent).toContain(
      "LinkedIn Ads needs an OAuth app configured on this server before it can connect.",
    );
    expect(hoisted.connectPlatform).not.toHaveBeenCalledWith("linkedin_ads", expect.anything());

    await act(async () => {
      button("Google Ads")?.click();
    });
    expect(hoisted.connectPlatform).toHaveBeenCalledWith("google_ads", expect.anything());
    expect(hoisted.syncNow).toHaveBeenCalledWith({ platform: "google_ads" });
  });

  it("shows why a connection failed instead of failing silently", async () => {
    hoisted.flags = { ...DEFAULT_MARKETING_FLAGS, marketingAdsDashboardEnabled: true };
    hoisted.adsOverview = {
      period: { from: "2027-01-01", to: "2027-01-10", todayExcluded: true },
      connectionState: "disconnected",
      accounts: [],
      totalsByCurrency: [],
      campaigns: [],
      daily: [],
    };
    hoisted.connectPlatform.mockRejectedValue(new Error("Authorization was denied."));

    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );
    const meta = [...container.querySelectorAll("button")].find(
      (btn) => btn.textContent === "Meta Ads",
    );
    await act(async () => {
      meta?.click();
    });
    expect(container.textContent).toContain("Authorization was denied.");
    expect(hoisted.syncNow).not.toHaveBeenCalled();
  });

  it("renders Engagement tab with matched B2B companies and LGPD Forget action when enabled", async () => {
    hoisted.flags = { ...DEFAULT_MARKETING_FLAGS, instagramEngagementEnabled: true };

    await act(async () =>
      root.render(
        <MemoryRouter>
          <MarketingPage />
        </MemoryRouter>,
      ),
    );

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual(["Engagement"]);
    expect(container.textContent).toContain("Acme Tecnologia");
    expect(container.textContent).toContain("Companies that engaged on Instagram");
    expect(container.textContent).not.toContain("Leads PF");

    const forgetBtn = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Forget"),
    );
    expect(forgetBtn).toBeDefined();
    await act(async () => {
      forgetBtn?.click();
    });
    expect(hoisted.forgetHandle).toHaveBeenCalledWith("joao.pessoal");
  });
});
