import { describe, expect, it } from "vitest";
import {
  AD_PLATFORM_TOOLKITS,
  adPlatformsNeedingAppSetup,
  decimalToMicros,
  syncSpaceAds,
  syncWindowForAccount,
} from "./ads-sync.js";
import { ComposioConnector } from "./composio-connector.js";
import { FakeComposioClient } from "./composio-fake.js";
import { createComposioSchemaGuard } from "./composio-schema-guard.js";

function createFakeAdsPrisma(seed?: {
  connections?: Array<{
    id: string;
    spaceId: string;
    userId: string;
    connectorId: string;
    provider: string;
    status: string;
    displayName: string;
    providerRef: string | null;
    updatedAt: Date;
  }>;
}) {
  const accounts = new Map<string, Record<string, unknown>>();
  const campaigns = new Map<string, Record<string, unknown>>();
  const metrics = new Map<string, Record<string, unknown>>();
  const syncRuns: Array<Record<string, unknown>> = [];
  let seq = 0;

  const core = {
    adCampaign: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: {
          adAccountId_externalCampaignId: { adAccountId: string; externalCampaignId: string };
        };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const key = `${where.adAccountId_externalCampaignId.adAccountId}::${where.adAccountId_externalCampaignId.externalCampaignId}`;
        const existing = campaigns.get(key);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `cmp_${++seq}`, ...create };
        campaigns.set(key, row);
        return row;
      },
    },
    adMetricDaily: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { campaignId_date: { campaignId: string; date: string } };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const key = `${where.campaignId_date.campaignId}::${where.campaignId_date.date}`;
        const existing = metrics.get(key);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `met_${++seq}`, ...create };
        metrics.set(key, row);
        return row;
      },
    },
  };

  return {
    accounts,
    campaigns,
    metrics,
    syncRuns,
    prisma: {
      ...core,
      connection: {
        findMany: async ({
          where,
        }: {
          where: {
            spaceId: string;
            connectorId: string;
            provider: { in: string[] };
            status: string;
          };
        }) =>
          (seed?.connections ?? []).filter(
            (c) =>
              c.spaceId === where.spaceId &&
              c.connectorId === where.connectorId &&
              c.status === where.status &&
              where.provider.in.includes(c.provider),
          ),
      },
      adAccount: {
        findMany: async ({ where }: { where: { spaceId: string } }) =>
          [...accounts.values()].filter((a) => a.spaceId === where.spaceId),
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: {
            spaceId_platform_externalAccountId: {
              spaceId: string;
              platform: string;
              externalAccountId: string;
            };
          };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const k = where.spaceId_platform_externalAccountId;
          const key = `${k.spaceId}::${k.platform}::${k.externalAccountId}`;
          const existing = accounts.get(key);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const row = {
            id: `acc_${++seq}`,
            lastSyncedAt: null,
            lastError: null,
            ...create,
          };
          accounts.set(key, row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const found = [...accounts.values()].find((a) => a.id === where.id);
          if (found) Object.assign(found, data);
          return found;
        },
      },
      adSyncRun: {
        findFirst: async ({
          where,
        }: {
          where: {
            spaceId: string;
            adAccountId: string;
            trigger: { in: string[] };
            startedAt: { gte: Date };
          };
        }) =>
          syncRuns
            .filter(
              (r) =>
                r.spaceId === where.spaceId &&
                r.adAccountId === where.adAccountId &&
                where.trigger.in.includes(String(r.trigger)) &&
                (r.startedAt as Date).getTime() >= where.startedAt.gte.getTime(),
            )
            .at(-1) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `run_${++seq}`, startedAt: new Date("2027-01-11T12:00:00Z"), ...data };
          syncRuns.push(row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const found = syncRuns.find((r) => r.id === where.id);
          if (found) Object.assign(found, data);
          return found;
        },
      },
      $transaction: async <T>(fn: (tx: typeof core) => Promise<T>): Promise<T> => fn(core),
    } as never,
  };
}

describe("ads-sync", () => {
  it("converts decimal spend strings cleanly to integer micros", () => {
    expect(decimalToMicros("125.50")).toBe(125_500_000n);
    expect(decimalToMicros("0.0123456")).toBe(12_345n);
    expect(decimalToMicros("-5.00")).toBe(0n);
  });

  it("uses 30-day backfill when never synced and 14-day rolling window afterwards", () => {
    const now = new Date("2027-01-31T10:00:00Z");
    const first = syncWindowForAccount(null, now);
    expect(first).toEqual({ fromDate: "2027-01-01", toDate: "2027-01-30" });
    const next = syncWindowForAccount(new Date("2027-01-30T10:00:00Z"), now);
    expect(next).toEqual({ fromDate: "2027-01-17", toDate: "2027-01-30" });
  });

  it("queries Google Ads child accounts only (skipping MCC), syncs Meta & LinkedIn, and enforces 1h manual rate limit", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "googleads");
    fake.connect("user-1", "metaads");
    fake.connect("user-1", "linkedin_ads");

    const db = createFakeAdsPrisma({
      connections: [
        {
          id: "c-gads",
          spaceId: "space-1",
          userId: "user-1",
          connectorId: "composio",
          provider: "googleads",
          status: "connected",
          displayName: "Google Ads",
          providerRef: null,
          updatedAt: new Date(),
        },
        {
          id: "c-fb",
          spaceId: "space-1",
          userId: "user-1",
          connectorId: "composio",
          provider: "metaads",
          status: "connected",
          displayName: "Meta Ads",
          providerRef: null,
          updatedAt: new Date(),
        },
        {
          id: "c-li",
          spaceId: "space-1",
          userId: "user-1",
          connectorId: "composio",
          provider: "linkedin_ads",
          status: "connected",
          displayName: "LinkedIn Ads",
          providerRef: null,
          updatedAt: new Date(),
        },
      ],
    });

    const composio = new ComposioConnector({ client: fake });
    const res = await syncSpaceAds(
      {
        prisma: db.prisma,
        composio: async () => composio,
        schemaGuard: createComposioSchemaGuard(),
        now: () => new Date("2027-01-11T12:00:00Z"),
        sleep: async () => undefined,
      },
      "space-1",
      { trigger: "manual" },
    );

    expect(res.errors).toEqual([]);
    expect(res.syncedAccounts).toBe(3);
    // Google: 1 day. Meta: 2 days over two pages. LinkedIn: 1 day.
    expect(res.rowsUpserted).toBe(4);

    // Manager MCC account (9990000001) must never be added or read for metrics, and its
    // client account, which is also directly accessible, is added once.
    const gaqlCalls = fake.executions.filter((e) => e.tool === "GOOGLEADS_SEARCH_STREAM_GAQL");
    expect(gaqlCalls).toHaveLength(1);
    expect(gaqlCalls[0]?.args.customer_id).toBe("1112223333");
    const googleAccounts = [...db.accounts.values()].filter((a) => a.platform === "google_ads");
    expect(googleAccounts).toHaveLength(1);
    expect(googleAccounts[0]).toMatchObject({
      externalAccountId: "1112223333",
      name: "Althius Google Search",
      currency: "BRL",
    });
    expect(
      [...db.campaigns.values()].find((c) => c.externalCampaignId === "g_cmp_1"),
    ).toMatchObject({
      name: "Search B2B",
    });

    // Meta: the real catalog tools, with the account's act_ id and a daily campaign window.
    const insightCalls = fake.executions.filter((e) => e.tool === "METAADS_GET_INSIGHTS");
    expect(insightCalls).toHaveLength(2);
    expect(insightCalls[0]?.args).toMatchObject({
      object_id: "act_101",
      level: "campaign",
      time_increment: "1",
      time_range: { since: "2026-12-12", until: "2027-01-10" },
    });
    expect(insightCalls[1]?.args.after).toBe("cursor-2");
    expect(fake.executions.some((e) => e.tool.startsWith("FACEBOOK_"))).toBe(false);
    const metaCampaign = [...db.campaigns.values()].find((c) => c.externalCampaignId === "m_cmp_1");
    // Status comes from the campaign list; leads from the lead actions.
    expect(metaCampaign).toMatchObject({ status: "paused", objective: "OUTCOME_LEADS" });
    const metaMetrics = [...db.metrics.values()].filter(
      (m) => m.campaignId === (metaCampaign as { id: string }).id,
    );
    expect(metaMetrics.map((m) => m.leads).sort()).toEqual([1, 5]);
    expect(metaMetrics.map((m) => m.spendMicros)).toEqual([125_500_000n, 20_000_000n]);

    // Manual sync within the same hour must be rate-limited.
    const repeat = await syncSpaceAds(
      {
        prisma: db.prisma,
        composio: async () => composio,
        now: () => new Date("2027-01-11T12:15:00Z"),
        sleep: async () => undefined,
      },
      "space-1",
      { trigger: "manual" },
    );
    expect(repeat.rateLimited).toBe(true);
    expect(repeat.syncedAccounts).toBe(0);
  });

  it("retries 429 with backoff and blocks execution cleanly when schema drifts", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "metaads");
    fake.seedToolErrorSequence("METAADS_GET_INSIGHTS", ["HTTP 429 Too Many Requests"]);

    const db = createFakeAdsPrisma({
      connections: [
        {
          id: "c-fb",
          spaceId: "space-1",
          userId: "user-1",
          connectorId: "composio",
          provider: "metaads",
          status: "connected",
          displayName: "Meta Ads",
          providerRef: null,
          updatedAt: new Date(),
        },
      ],
    });

    const sleepCalls: number[] = [];
    const composio = new ComposioConnector({ client: fake });
    const recovered = await syncSpaceAds(
      {
        prisma: db.prisma,
        composio: async () => composio,
        schemaGuard: createComposioSchemaGuard(),
        now: () => new Date("2027-01-11T12:00:00Z"),
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
        baseBackoffMs: 25,
        maxRetries: 2,
      },
      "space-1",
      { trigger: "worker" },
    );
    expect(recovered.errors).toEqual([]);
    expect(recovered.syncedAccounts).toBe(1);
    expect(sleepCalls).toEqual([25]);

    // Schema drift blocks METAADS_GET_INSIGHTS cleanly.
    fake.seedToolSchema("METAADS_GET_INSIGHTS", {
      type: "object",
      properties: { broken_field: { type: "string" } },
      required: ["broken_field"],
    });
    const beforeCalls = fake.executions.filter((e) => e.tool === "METAADS_GET_INSIGHTS").length;
    const drifted = await syncSpaceAds(
      {
        prisma: db.prisma,
        composio: async () => composio,
        schemaGuard: createComposioSchemaGuard(),
        now: () => new Date("2027-01-11T18:00:00Z"),
        sleep: async () => undefined,
      },
      "space-1",
      { trigger: "worker" },
    );
    expect(drifted.syncedAccounts).toBe(0);
    expect(drifted.errors[0]).toContain("Input schema mismatch");
    expect(fake.executions.filter((e) => e.tool === "METAADS_GET_INSIGHTS")).toHaveLength(
      beforeCalls,
    );
  });

  it("connects Meta Ads and Google Ads through their Composio toolkits, never the Facebook pages one", () => {
    expect(AD_PLATFORM_TOOLKITS.meta_ads).toEqual(["metaads"]);
    expect(AD_PLATFORM_TOOLKITS.google_ads).toEqual(["googleads"]);
  });

  it("asks for an OAuth app only for the networks that have no shared sign-in", () => {
    // Nothing configured: Meta and LinkedIn need their app, Google connects without one.
    expect(adPlatformsNeedingAppSetup({ authConfigs: {}, connectedProviders: [] })).toEqual([
      "meta_ads",
      "linkedin_ads",
    ]);
    // Meta's app configured: only LinkedIn is left.
    expect(
      adPlatformsNeedingAppSetup({ authConfigs: { metaads: "ac_1" }, connectedProviders: [] }),
    ).toEqual(["linkedin_ads"]);
    // An already connected network never needs setup.
    expect(
      adPlatformsNeedingAppSetup({
        authConfigs: {},
        connectedProviders: ["googleads", "METAADS"],
      }),
    ).toEqual(["linkedin_ads"]);
  });
});
