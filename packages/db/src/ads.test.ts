import { describe, expect, it } from "vitest";
import { getAdsOverview, safeComputeRatios } from "./ads.js";

describe("ads math & multi-currency aggregation", () => {
  it("returns null CTR/CPC/CPL when denominator is zero", () => {
    expect(
      safeComputeRatios({
        spendMicros: 50_000_000n,
        impressions: 0n,
        clicks: 0n,
        leads: 0,
      }),
    ).toEqual({
      ctr: null,
      cpcMicros: null,
      cplMicros: null,
    });

    expect(
      safeComputeRatios({
        spendMicros: 100_000_000n,
        impressions: 1_000n,
        clicks: 25n,
        leads: 5,
      }),
    ).toEqual({
      ctr: 0.025,
      cpcMicros: "4000000",
      cplMicros: "20000000",
    });
  });

  it("never sums differing currencies and excludes partial current day by default", async () => {
    const accounts = [
      {
        id: "acc-brl",
        spaceId: "space-1",
        platform: "meta_ads",
        externalAccountId: "act_1",
        name: "Conta BR",
        currency: "BRL",
        timezone: "America/Sao_Paulo",
        status: "connected",
        selected: true,
        connectionId: null,
        lastSyncedAt: null,
        lastError: null,
      },
      {
        id: "acc-usd",
        spaceId: "space-1",
        platform: "google_ads",
        externalAccountId: "123456",
        name: "Account US",
        currency: "USD",
        timezone: "UTC",
        status: "connected",
        selected: true,
        connectionId: null,
        lastSyncedAt: null,
        lastError: null,
      },
    ];

    const metrics = [
      {
        id: "m1",
        spaceId: "space-1",
        adAccountId: "acc-brl",
        campaignId: "cmp-1",
        date: "2027-01-10",
        currency: "BRL",
        spendMicros: 150_000_000n,
        impressions: 2_000n,
        clicks: 40n,
        conversions: 4,
        leads: 3,
        campaign: {
          id: "cmp-1",
          externalCampaignId: "c1",
          name: "Meta LeadGen",
          status: "active",
          objective: "LEADS",
        },
        adAccount: { id: "acc-brl", name: "Conta BR", platform: "meta_ads" },
      },
      {
        id: "m2",
        spaceId: "space-1",
        adAccountId: "acc-usd",
        campaignId: "cmp-2",
        date: "2027-01-10",
        currency: "USD",
        spendMicros: 20_000_000n,
        impressions: 500n,
        clicks: 10n,
        conversions: 1,
        leads: 0,
        campaign: {
          id: "cmp-2",
          externalCampaignId: "c2",
          name: "Google Search",
          status: "active",
          objective: null,
        },
        adAccount: { id: "acc-usd", name: "Account US", platform: "google_ads" },
      },
    ];

    const fakePrisma = {
      adAccount: { findMany: async () => accounts },
      adCampaign: {},
      adMetricDaily: {
        findMany: async ({ where }: { where: { date: { gte: string; lte: string } } }) =>
          metrics.filter((m) => m.date >= where.date.gte && m.date <= where.date.lte),
      },
    } as never;

    const overview = await getAdsOverview(fakePrisma, "space-1", {
      now: new Date("2027-01-11T14:00:00Z"),
    });

    expect(overview.period.todayExcluded).toBe(true);
    expect(overview.period.to).toBe("2027-01-10");
    expect(overview.totalsByCurrency).toHaveLength(2);
    expect(overview.totalsByCurrency.find((t) => t.currency === "BRL")).toMatchObject({
      spendMicros: "150000000",
      leads: 3,
      cplMicros: "50000000",
    });
    expect(overview.totalsByCurrency.find((t) => t.currency === "USD")).toMatchObject({
      spendMicros: "20000000",
      leads: 0,
      cplMicros: null,
    });
  });
});
