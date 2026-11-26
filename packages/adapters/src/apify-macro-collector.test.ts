import { describe, expect, it, vi } from "vitest";
import { EnrichmentCallError } from "./enrichment.js";
import type { DiscoveryCriteria } from "@althius/contracts";
import { DiscoveryCriteriaSchema } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import {
  apifyMacroFailureCode,
  createTokenApifyMacro,
  searchWithSourceChain,
  withApifyMacroFallback,
} from "./apify-macro-collector.js";
import { ADS_ACTOR, LINKEDIN_ADS_ACTOR } from "./platform-ads-discovery.js";
import { APIFY_BASE_URL } from "./apify-client.js";

const criteria: DiscoveryCriteria = DiscoveryCriteriaSchema.parse({
  signal: "abertura-de-vagas",
  query: "contabilidade",
});

const acme: FoundCompany = { name: "Acme Contábil", cnpj: "12345678000190" };

const provider = (
  impl: DiscoveryProvider["search"],
): DiscoveryProvider => ({ search: vi.fn(impl) });

describe("apifyMacroFailureCode", () => {
  it("maps payment and configuration refusals", () => {
    expect(apifyMacroFailureCode(new EnrichmentCallError("out_of_balance", "unpaid", 402))).toBe(
      "apify_out_of_balance",
    );
    expect(apifyMacroFailureCode(new EnrichmentCallError("not_configured", "no key", 401))).toBe(
      "apify_not_configured",
    );
    expect(apifyMacroFailureCode(new Error("Apify is not connected"))).toBe("apify_not_connected");
    expect(apifyMacroFailureCode(new Error("MONTHLY_TOTAL_USAGE_HARD_LIMIT_EXCEEDED"))).toBe(
      "apify_out_of_balance",
    );
    expect(apifyMacroFailureCode(new Error("boom"))).toBe("apify_unavailable");
  });
});

describe("searchWithSourceChain", () => {
  it("returns Apify rows when the macro collector works", async () => {
    const apify = provider(async () => [acme]);
    const fallback = provider(async () => []);
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([acme]);
    expect(fallback.search).not.toHaveBeenCalled();
    expect(stats.at(-1)?.sourceFailure).toBeUndefined();
  });

  it("falls back when Apify is out of balance and does not call that a source failure after success", async () => {
    const apify = provider(async () => {
      throw new EnrichmentCallError("out_of_balance", "The data service refused for payment.", 402);
    });
    const fallback = provider(async () => [acme]);
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([acme]);
    expect(fallback.search).toHaveBeenCalledOnce();
    expect(stats.at(-1)?.sourceFailure).toBeUndefined();
  });

  it("falls back when Apify returns nothing, and reports sourceFailure only when both fail", async () => {
    const apify = provider(async (_c, _l, _cost, onStats) => {
      onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "apify_empty" });
      return [];
    });
    const fallback = provider(async (_c, _l, _cost, onStats) => {
      onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "jobs_source_missing" });
      return [];
    });
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([]);
    expect(stats.at(-1)?.sourceFailure).toBe("jobs_source_missing");
  });

  it("reports a failure when every collector is missing, never a silent empty list", async () => {
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain([], criteria, 5, undefined, (s) => stats.push(s), undefined, "jobs_source_missing");
    expect(rows).toEqual([]);
    expect(stats.at(-1)?.sourceFailure).toBe("jobs_source_missing");
  });
});

describe("withApifyMacroFallback", () => {
  it("skips a missing Apify provider and uses the wired fallback", async () => {
    const fallback = provider(async () => [acme]);
    const wrapped = withApifyMacroFallback({ fallback, missingCode: "jobs_source_missing" });
    expect(await wrapped.search(criteria, 3)).toEqual([acme]);
  });
});

describe("createTokenApifyMacro ads", () => {
  it("uses the curious_coder Ads Library actor, keeps the token out of the URL, and matches Receita", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("apify-secret");
      expect(url.toLowerCase()).not.toContain("access_token=");
      if (url.includes("/users/me/limits")) {
        return new Response(
          JSON.stringify({ data: { current: { monthlyUsageUsd: 1.2 }, maxMonthlyUsageUsd: 5 } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      expect(url).toContain(`acts/${encodeURIComponent(ADS_ACTOR)}/run-sync-get-dataset-items`);
      expect(init?.method).toBe("POST");
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        startUrls?: Array<{ url?: string }>;
        activeStatus?: string;
      };
      expect(body.activeStatus).toBe("active");
      expect(body.startUrls?.[0]?.url).toContain("facebook.com/ads/library");
      expect(body.startUrls?.[0]?.url).toContain("country=BR");
      expect(body.startUrls?.[0]?.url).toContain("active_status=active");
      expect(body.startUrls?.[0]?.url).toContain("contabilidade");
      return new Response(
        JSON.stringify([
          {
            page_id: "42",
            snapshot: {
              page_name: "Contabilíssimo",
              title: "Abertura de empresa",
              link_url: "https://contabilissimo.com.br",
            },
            ad_archive_id: "111",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const registry = {
      byDomain: vi.fn(async () => [
        {
          cnpj: "12345678000190",
          legalName: "CONTABILISSIMO ASSESSORIA CONTABIL LTDA",
          city: "São Paulo",
          state: "SP",
        },
      ]),
      byNamePlace: vi.fn(async () => null),
    };
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      registry,
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-meta", country: "BR" },
      10,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toContain("CONTABILISSIMO");
    expect(found[0]?.cnpj).toBe("12345678000190");
    expect(found[0]?.domain).toBe("contabilissimo.com.br");
    expect(found[0]?.profile?.match?.tier).toBe("high");
    expect(registry.byDomain).toHaveBeenCalledWith("contabilissimo.com.br");
  });

  it("does not start the actor when the Apify plan is over its cap", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain("/users/me/limits");
      expect(url.toLowerCase()).not.toContain("apify-secret");
      return new Response(
        JSON.stringify({
          data: { current: { monthlyUsageUsd: 5.07 }, maxMonthlyUsageUsd: 5 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(
      provider.search({ query: "contabilidade", signal: "anuncios-meta", country: "BR" }, 10),
    ).rejects.toMatchObject({ kind: "out_of_balance" });
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("run-sync-get-dataset-items"))).toBe(false);
  });

  it("does not start an Apify actor for anuncios-google so the official Transparency source can run", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/users/me/limits")) {
        return new Response(
          JSON.stringify({ data: { current: { monthlyUsageUsd: 0.2 }, maxMonthlyUsageUsd: 5 } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const stats: Array<{ sourceFailure?: string }> = [];
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-google", country: "BR" },
      5,
      undefined,
      (row) => stats.push(row),
    );
    expect(found).toEqual([]);
    expect(stats[0]?.sourceFailure).toBe("apify_skipped_official_source");
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("run-sync-get-dataset-items"))).toBe(false);
  });

  it("uses the LinkedIn Ad Library actor with skipDetails and matches Receita from the payer name or site", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("apify-secret");
      if (url.includes("/users/me/limits")) {
        return new Response(
          JSON.stringify({ data: { current: { monthlyUsageUsd: 0.2 }, maxMonthlyUsageUsd: 5 } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      expect(url).toContain(`acts/${encodeURIComponent(LINKEDIN_ADS_ACTOR)}/run-sync-get-dataset-items`);
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        startUrls?: Array<{ url?: string }>;
        skipDetails?: boolean;
      };
      expect(body.skipDetails).toBe(true);
      expect(body.startUrls?.[0]?.url).toContain("linkedin.com/ad-library/search");
      expect(body.startUrls?.[0]?.url).toContain("contabilidade");
      expect(body.startUrls?.[0]?.url).toContain("countries=BR");
      return new Response(
        JSON.stringify([
          {
            adId: "272200366",
            advertiserName: "Aurora Contábil",
            paidBy: "ESCRITORIO CONTABIL AURORA LTDA",
            clickUrl: "https://auroracontabil.com.br/lp",
            headline: "Abertura de empresa",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const registry = {
      byDomain: vi.fn(async () => [
        {
          cnpj: "12345678000190",
          legalName: "ESCRITORIO CONTABIL AURORA LTDA",
          city: "São Paulo",
          state: "SP",
        },
      ]),
      byNamePlace: vi.fn(async () => null),
    };
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      registry,
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-linkedin", country: "BR" },
      5,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("12345678000190");
    expect(found[0]?.domain).toBe("auroracontabil.com.br");
    expect(found[0]?.evidence?.source ?? (found[0]?.evidence as { source?: string }[] | undefined)?.[0]?.source).toBe(
      "linkedin-ads",
    );
    expect(registry.byDomain).toHaveBeenCalledWith("auroracontabil.com.br");
  });
});
