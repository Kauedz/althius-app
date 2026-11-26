import { describe, expect, it, vi } from "vitest";
import { META_AD_LIBRARY_TOS_SOURCE_FAILURE } from "./meta-ad-library.js";
import {
  collectProviderBalances,
  parseApifyLimits,
  parseCreditUsage,
  PROVIDER_BILLING_URLS,
} from "./provider-balances.js";

describe("parseApifyLimits", () => {
  it("reads plan, monthly usage, cap and a reset date", () => {
    const parsed = parseApifyLimits({
      data: {
        current: { monthlyUsageUsd: 5.07 },
        maxMonthlyUsageUsd: 5,
        monthlyUsageCycleStartDateIso: "2026-11-07T23:59:59.000Z",
        plan: { id: "FREE", name: "Free" },
        effectivePlatformFeatures: {
          ACTORS: { isEnabled: false, disabledReasonType: "MONTHLY_TOTAL_USAGE_HARD_LIMIT_EXCEEDED" },
        },
      },
    });
    expect(parsed.used).toBe(5.07);
    expect(parsed.cap).toBe(5);
    expect(parsed.plan).toBe("Free");
    expect(parsed.hardLimited).toBe(true);
    expect(parsed.resetAt).toBe("2026-12-07T23:59:59.000Z");
  });
});

describe("parseCreditUsage", () => {
  it("reads Lusha-style totals and Hunter search credits", () => {
    expect(parseCreditUsage({ used: 200, total: 1000, remaining: 800 })).toEqual({
      used: 200,
      cap: 1000,
    });
    expect(
      parseCreditUsage({
        data: { plan_name: "Free", requests: { searches: { used: 10, available: 15 } } },
      }),
    ).toEqual({ used: 10, cap: 25, plan: "Free" });
  });
});

describe("collectProviderBalances", () => {
  it("reports Apify over cap, Meta ToS, health, and Lusha credits without leaking secrets", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("apify-secret");
      expect(url.toLowerCase()).not.toContain("meta-secret");
      expect(url.toLowerCase()).not.toContain("lusha-secret");
      if (url.includes("/users/me/limits")) {
        return new Response(
          JSON.stringify({
            data: {
              current: { monthlyUsageUsd: 5.07 },
              maxMonthlyUsageUsd: 5,
              monthlyUsageCycleStartDateIso: "2026-11-07T23:59:59.000Z",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/users/me") && url.includes("apify.com")) {
        return new Response(JSON.stringify({ data: { plan: { id: "FREE", name: "Free" } } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("graph.facebook.com")) {
        expect(url.toLowerCase()).not.toContain("access_token");
        return new Response(
          JSON.stringify({ error: { code: 10, error_subcode: 2332002, message: "permission" } }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("lusha.com/account/usage")) {
        return new Response(JSON.stringify({ used: 80, total: 100, remaining: 20 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("firecrawl") || url.includes("searxng") || url.includes(":3002") || url.includes(":8080")) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("missing", { status: 404 });
    });

    const report = await collectProviderBalances({
      apifyToken: "apify-secret",
      metaToken: "meta-secret",
      lushaToken: "lusha-secret",
      firecrawlBaseUrl: "http://firecrawl:3002",
      searxngBaseUrl: "http://searxng:8080",
      fetch: fetchImpl as unknown as typeof fetch,
      now: new Date("2026-11-26T12:00:00.000Z"),
    });

    const dumped = JSON.stringify(report);
    expect(dumped).not.toContain("apify-secret");
    expect(dumped).not.toContain("meta-secret");
    expect(dumped).not.toContain("lusha-secret");

    const apify = report.providers.find((row) => row.id === "apify");
    expect(apify).toMatchObject({
      configured: true,
      status: "exhausted",
      warning: true,
      plan: "Free",
      used: 5.07,
      cap: 5,
      billingUrl: PROVIDER_BILLING_URLS.apify,
    });
    expect(apify?.detail).toMatch(/esgotado/i);

    const meta = report.providers.find((row) => row.id === "meta_ad_library");
    expect(meta?.status).toBe("sem_acesso");
    expect(meta?.detail).toBe(META_AD_LIBRARY_TOS_SOURCE_FAILURE);
    expect(meta?.billingUrl).toBe(PROVIDER_BILLING_URLS.meta_ad_library);

    expect(report.providers.find((row) => row.id === "firecrawl")?.status).toBe("healthy");
    expect(report.providers.find((row) => row.id === "searxng")?.status).toBe("healthy");

    const lusha = report.providers.find((row) => row.id === "lusha");
    expect(lusha).toMatchObject({ status: "low", used: 80, cap: 100, warning: true });

    expect(report.providers.find((row) => row.id === "hunter")?.status).toBe("not_configured");
    expect(report.warning).toBe(true);
  });
});
