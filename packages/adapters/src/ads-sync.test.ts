import { describe, expect, it } from "vitest";
import { decimalToMicros, syncSpaceAds, syncWindowForAccount } from "./ads-sync.js";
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
    fake.connect("user-1", "facebook");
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
          provider: "facebook",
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
    expect(res.rowsUpserted).toBe(3);

    // Manager MCC account (9990000001) must never be added or queried.
    const gaqlCalls = fake.executions.filter((e) => e.tool === "GOOGLEADS_SEARCH_STREAM");
    expect(gaqlCalls).toHaveLength(1);
    expect(gaqlCalls[0]?.args.customer_id).toBe("1112223333");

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
    fake.connect("user-1", "facebook");
    fake.seedToolErrorSequence("FACEBOOK_GET_AD_INSIGHTS", ["HTTP 429 Too Many Requests"]);

    const db = createFakeAdsPrisma({
      connections: [
        {
          id: "c-fb",
          spaceId: "space-1",
          userId: "user-1",
          connectorId: "composio",
          provider: "facebook",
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
    expect(recovered.syncedAccounts).toBe(1);
    expect(sleepCalls).toEqual([25]);

    // Schema drift blocks FACEBOOK_GET_AD_INSIGHTS cleanly.
    fake.seedToolSchema("FACEBOOK_GET_AD_INSIGHTS", {
      type: "object",
      properties: { broken_field: { type: "string" } },
      required: ["broken_field"],
    });
    const beforeCalls = fake.executions.filter((e) => e.tool === "FACEBOOK_GET_AD_INSIGHTS").length;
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
    expect(fake.executions.filter((e) => e.tool === "FACEBOOK_GET_AD_INSIGHTS")).toHaveLength(
      beforeCalls,
    );
  });
});
