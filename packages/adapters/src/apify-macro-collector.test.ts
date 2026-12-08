import type { DiscoveryCriteria } from "@althius/contracts";
import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  apifyMacroFailureCode,
  createTokenApifyMacro,
  searchWithSourceChain,
  withApifyMacroFallback,
} from "./apify-macro-collector.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import {
  ADS_ACTOR,
  FALLBACK_ADS_ACTOR,
  GOOGLE_ADS_ACTOR,
  LINKEDIN_ADS_ACTOR,
} from "./platform-ads-discovery.js";

const criteria: DiscoveryCriteria = DiscoveryCriteriaSchema.parse({
  signal: "abertura-de-vagas",
  query: "contabilidade",
});

const acme: FoundCompany = { name: "Acme Contábil", cnpj: "12345678000190" };

const provider = (impl: DiscoveryProvider["search"]): DiscoveryProvider => ({
  search: vi.fn(impl),
});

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
    const rows = await searchWithSourceChain(
      [],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
      undefined,
      "jobs_source_missing",
    );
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
        urls?: Array<{ url?: string }>;
        startUrls?: Array<{ url?: string }>;
        count?: number;
        scrapeAdDetails?: boolean;
        "scrapePageAds.activeStatus"?: string;
        "scrapePageAds.countryCode"?: string;
      };
      expect(body.startUrls).toBeUndefined();
      expect(body.count).toBe(10);
      expect(body.scrapeAdDetails).toBe(false);
      expect(body["scrapePageAds.activeStatus"]).toBe("active");
      expect(body["scrapePageAds.countryCode"]).toBe("BR");
      expect(body.urls?.[0]?.url).toContain("facebook.com/ads/library");
      expect(body.urls?.[0]?.url).toContain("country=BR");
      expect(body.urls?.[0]?.url).toContain("active_status=active");
      expect(body.urls?.[0]?.url).toContain("contabilidade");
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

  it("runs the Google Ads Transparency actor for anuncios-google as the official-source fallback", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("apify-secret");
      if (url.includes("/users/me/limits")) {
        return new Response(
          JSON.stringify({ data: { current: { monthlyUsageUsd: 0.2 }, maxMonthlyUsageUsd: 5 } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      expect(url).toContain(
        `acts/${encodeURIComponent(GOOGLE_ADS_ACTOR)}/run-sync-get-dataset-items`,
      );
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        queries?: string[];
        regionCode?: string;
        maxItems?: number;
      };
      expect(body.queries?.[0]).toBe("contabilidade");
      expect(body.regionCode).toBe("BR");
      expect(body.maxItems).toBeGreaterThan(0);
      return new Response(
        JSON.stringify([
          { advertiserName: "BL Contabilidade", landingDomain: "blcontabilidade.com.br" },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-google", country: "BR" },
      5,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("BL Contabilidade");
    expect(found[0]?.domain).toBe("blcontabilidade.com.br");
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
      expect(url).toContain(
        `acts/${encodeURIComponent(LINKEDIN_ADS_ACTOR)}/run-sync-get-dataset-items`,
      );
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
    expect(
      found[0]?.evidence?.source ??
        (found[0]?.evidence as { source?: string }[] | undefined)?.[0]?.source,
    ).toBe("linkedin-ads");
    expect(registry.byDomain).toHaveBeenCalledWith("auroracontabil.com.br");
  });
});

describe("createTokenApifyMacro Meta actor fallback and jobs match", () => {
  const limitsOk = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/users/me/limits")) {
      return new Response(
        JSON.stringify({ data: { current: { monthlyUsageUsd: 0.2 }, maxMonthlyUsageUsd: 5 } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return undefined;
  };

  it("retries a 400 from curious_coder with the apify facebook-ads-scraper fallback", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const limited = await limitsOk(input);
      if (limited) return limited;
      if (url.includes(`acts/${encodeURIComponent(ADS_ACTOR)}/run-sync-get-dataset-items`)) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          urls?: unknown;
          startUrls?: unknown;
        };
        expect(body.urls).toBeDefined();
        expect(body.startUrls).toBeUndefined();
        return new Response(
          JSON.stringify({
            error: { type: "invalid-input", message: "Field startUrls is not expected" },
          }),
          {
            status: 400,
            headers: { "content-type": "application/json" },
          },
        );
      }
      expect(url).toContain(
        `acts/${encodeURIComponent(FALLBACK_ADS_ACTOR)}/run-sync-get-dataset-items`,
      );
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        startUrls?: Array<{ url?: string }>;
      };
      expect(body.startUrls?.[0]?.url).toContain("facebook.com/ads/library");
      return new Response(
        JSON.stringify([
          {
            snapshot: { page_name: "Yellow Contabilidade", title: "Abertura de empresa" },
            ad_archive_id: "222",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "ads",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-meta", country: "BR" },
      5,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("Yellow Contabilidade");
    const actorUrls = fetchImpl.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes("run-sync-get-dataset-items"));
    expect(actorUrls).toHaveLength(2);
  });

  it("matches a Gupy job to Receita by website or legal name", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const limited = await limitsOk(input);
      if (limited) return limited;
      return new Response(
        JSON.stringify([
          {
            companyName: "Grupo Itavema",
            title: "Analista fiscal",
            website: "https://www.itavema.com.br",
            city: "São Paulo",
            state: "SP",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const registry = {
      byDomain: vi.fn(async () => [
        {
          cnpj: "11222333000181",
          legalName: "ITAVEMA VEICULOS LTDA",
          city: "São Paulo",
          state: "SP",
        },
      ]),
      byNamePlace: vi.fn(async () => null),
    };
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "jobs",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      registry,
    });
    const found = await provider.search(
      {
        query: "analista",
        signal: "abertura-de-vagas",
        jobRoles: ["Analista fiscal"],
        country: "BR",
      },
      3,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("11222333000181");
    expect(found[0]?.domain).toBe("itavema.com.br");
    expect(found[0]?.profile?.match?.tier).toBe("high");
    expect(registry.byDomain).toHaveBeenCalledWith("itavema.com.br");
  });

  it("derives the employer from a Gupy posting instead of the gupy.io host, then matches Receita by name", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const limited = await limitsOk(input);
      if (limited) return limited;
      return new Response(
        JSON.stringify([
          {
            companyName: "Carreiras Decathlon",
            title: "Analista fiscal",
            careerPageWebsite: "https://decathlon.gupy.io",
            city: "São Paulo",
            state: "SP",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const registry = {
      byDomain: vi.fn(async () => []),
      byNamePlace: vi.fn(async () => ({
        cnpj: "55663543000198",
        legalName: "DECATHLON BRASIL LTDA",
        city: "São Paulo",
        state: "SP",
      })),
    };
    const provider = createTokenApifyMacro({
      token: async () => "apify-secret",
      kind: "jobs",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      registry,
    });
    const found = await provider.search(
      {
        query: "analista",
        signal: "abertura-de-vagas",
        jobRoles: ["Analista fiscal"],
        country: "BR",
      },
      3,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("DECATHLON BRASIL LTDA");
    expect(found[0]?.domain).toBeUndefined();
    expect(found[0]?.cnpj).toBe("55663543000198");
    expect(registry.byDomain).not.toHaveBeenCalled();
    expect(registry.byNamePlace).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Decathlon", state: "SP" }),
    );
  });
});
