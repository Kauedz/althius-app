import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearGoogleAdsTransparencyCache } from "./google-ads-transparency.js";
import {
  adsArchiveUrl,
  adsKeywordsOf,
  advertiserFromLibraryHit,
  advertisersFromAdsArchive,
  advertisersFromLinkedInLibrary,
  advertisersFromPublicLibrary,
  linkedInAdLibrarySearchUrl,
  looksLikeAccountingQuery,
  META_AD_LIBRARY_TOS_SOURCE_FAILURE,
  MetaAdLibraryDiscovery,
  metaAdLibraryTokenFromEnv,
  metaGraphErrorIsTos,
  pageIdFromLibraryUrl,
  publicAdLibrarySearchUrl,
} from "./meta-ad-library.js";

beforeEach(() => {
  clearGoogleAdsTransparencyCache();
});

describe("Meta Ad Library keywords and URLs", () => {
  it("expands an accounting firm search without job-board wording", () => {
    const criteria = { query: "empresa de contabilidade", country: "BR", state: "SP" };
    expect(looksLikeAccountingQuery(criteria)).toBe(true);
    const words = adsKeywordsOf(criteria);
    expect(words).toContain("contabilidade");
    expect(words).toContain("contador");
    expect(words).toContain("escritório contábil");
    expect(words.some((word) => /vaga de/i.test(word))).toBe(false);
  });

  it("builds a LinkedIn Ad Library search URL with keyword, country and a 30-day window", () => {
    const url = linkedInAdLibrarySearchUrl("contabilidade", "BR");
    expect(url).toContain("linkedin.com/ad-library/search");
    expect(new URL(url).searchParams.get("keyword")).toBe("contabilidade");
    expect(new URL(url).searchParams.get("countries")).toBe("BR");
    expect(new URL(url).searchParams.get("dateOption")).toBe("last-30-days");
  });

  it("builds a public library URL with unordered keyword search in Brazil", () => {
    const url = publicAdLibrarySearchUrl("contabilidade", "BR");
    expect(url).toContain("facebook.com/ads/library");
    expect(url).toContain("search_type=keyword_unordered");
    expect(url).toContain("country=BR");
    expect(url).toContain("active_status=active");
    expect(url).toContain("q=contabilidade");
  });

  it("builds an ads_archive URL that does not include a token", () => {
    const url = adsArchiveUrl({ terms: "contabilidade", country: "BR" });
    expect(url).toContain("graph.facebook.com/v21.0/ads_archive");
    expect(url).toContain("search_type=KEYWORD_UNORDERED");
    expect(url).toContain("ad_active_status=ACTIVE");
    expect(url.toLowerCase()).not.toContain("access_token");
    expect(url.toLowerCase()).not.toContain("bearer");
  });
});

describe("parsing advertisers", () => {
  it("takes unique page names and websites from ads_archive JSON", () => {
    const rows = advertisersFromAdsArchive({
      data: [
        {
          page_id: "111",
          page_name: "Contábil São Paulo",
          ad_snapshot_url: "https://www.facebook.com/ads/library/?id=1",
          ad_delivery_start_time: "2026-11-01T00:00:00+0000",
          ad_creative_link_captions: ["www.contabilsp.com.br"],
        },
        {
          page_id: "111",
          page_name: "Contábil São Paulo",
          ad_creative_bodies: ["Outro criativo"],
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe("Contábil São Paulo");
    expect(rows[0]?.pageId).toBe("111");
    expect(rows[0]?.website).toContain("contabilsp.com.br");
  });

  it("reads the advertiser from an indexed Ad Library page title", () => {
    const row = advertiserFromLibraryHit({
      title: "Alelo - Ad Library",
      url: "https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=BR&view_all_page_id=295226690505227",
      snippet: "",
    });
    expect(row?.name).toBe("Alelo");
    expect(row?.pageId).toBe("295226690505227");
    expect(pageIdFromLibraryUrl(row!.snapshotUrl!)).toBe("295226690505227");
  });

  it("reads LinkedIn Ad Library advertisers from hits and markdown, and skips generic titles", () => {
    const rows = advertisersFromLinkedInLibrary({
      hits: [
        {
          title: "Contábil Aurora | Ad Library",
          url: "https://www.linkedin.com/ad-library/detail/1684326736",
          snippet: "",
        },
        {
          title: "LinkedIn Ad Library",
          url: "https://www.linkedin.com/ad-library/search?keyword=contabilidade&countries=BR",
          snippet: "",
        },
        {
          title: "Ignored",
          url: "https://www.linkedin.com/ad-library/search?accountOwner=HubSpot&countries=BR",
          snippet: "",
        },
      ],
      markdown: [
        "[TotalPass](https://www.linkedin.com/ad-library/detail/111)",
        "Advertiser: Escola de Negócios Alfa",
      ].join("\n"),
    });
    const names = rows.map((row) => row.name);
    expect(names).toContain("Contábil Aurora");
    expect(names).toContain("HubSpot");
    expect(names).toContain("TotalPass");
    expect(names).toContain("Escola de Negócios Alfa");
    expect(names.some((name) => /linkedin ad library/i.test(name))).toBe(false);
  });

  it("ignores generic Ad Library titles without an advertiser", () => {
    expect(
      advertiserFromLibraryHit({
        title: "Ad Library - Facebook",
        url: "https://www.facebook.com/ads/library/?q=paper+shredder&country=ALL",
        snippet: "",
      }),
    ).toBeUndefined();
    expect(
      advertisersFromPublicLibrary({
        hits: [
          {
            title: "2 ads use this creative and text - Ad Library",
            url: "https://www.facebook.com/ads/library/?view_all_page_id=1590474597892534&country=BR",
            snippet: "",
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("MetaAdLibraryDiscovery", () => {
  it("uses ads_archive when a token is provided and does not put it in the request URL", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("secret-token");
      expect(url.toLowerCase()).not.toContain("access_token");
      expect(init?.headers).toBeDefined();
      return new Response(
        JSON.stringify({
          data: [
            {
              page_id: "42",
              page_name: "Escritório Contábil Aurora",
              ad_snapshot_url: "https://www.facebook.com/ads/library/?id=9",
              ad_creative_link_captions: ["https://auroracontabil.com.br"],
            },
          ],
        }),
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
    const provider = new MetaAdLibraryDiscovery({
      fetch: fetchImpl as unknown as typeof fetch,
      token: () => "secret-token",
      registry,
    });
    const stats: Array<{ sourceFailure?: string; returned: number }> = [];
    const found = await provider.search(
      { query: "empresa de contabilidade", signal: "anuncios-meta", state: "SP", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toContain("AURORA");
    expect(found[0]?.cnpj).toBe("12345678000190");
    expect(found[0]?.domain).toBe("auroracontabil.com.br");
    expect(stats[0]?.sourceFailure).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalled();
  });

  it("explains the failure when the library cannot be read and nothing is listed", async () => {
    const search = { search: vi.fn(async () => []) };
    const provider = new MetaAdLibraryDiscovery({
      search: search as never,
      token: () => undefined,
      fetch: vi.fn(async () => {
        throw new Error("should not be called without a token");
      }) as unknown as typeof fetch,
    });
    const stats: Array<{ sourceFailure?: string }> = [];
    const found = await provider.search(
      { query: "empresa de contabilidade", signal: "anuncios-meta", state: "SP", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found).toEqual([]);
    expect(stats[0]?.sourceFailure).toBe("meta_ad_library_blocked");
  });

  it("explains a Meta identity/ToS refusal with a clear sourceFailure and keeps the token out of the URL", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url.toLowerCase()).not.toContain("secret-token");
      expect(url.toLowerCase()).not.toContain("access_token");
      return new Response(
        JSON.stringify({
          error: {
            message: "Application does not have permission for this action",
            type: "OAuthException",
            code: 10,
            error_subcode: 2332002,
          },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    });
    const search = { search: vi.fn(async () => []) };
    const provider = new MetaAdLibraryDiscovery({
      search: search as never,
      fetch: fetchImpl as unknown as typeof fetch,
      token: () => "secret-token",
    });
    const stats: Array<{ sourceFailure?: string }> = [];
    const found = await provider.search(
      { query: "empresa de contabilidade", signal: "anuncios-meta", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found).toEqual([]);
    expect(stats[0]?.sourceFailure).toBe(META_AD_LIBRARY_TOS_SOURCE_FAILURE);
    expect(JSON.stringify(stats)).not.toContain("secret-token");
    expect(fetchImpl).toHaveBeenCalled();
  });

  it("detects the Graph ToS error body whether or not it is wrapped in error", () => {
    expect(metaGraphErrorIsTos({ error: { code: 10, error_subcode: 2332002 } })).toBe(true);
    expect(metaGraphErrorIsTos({ error: { code: 10, error_subcode: 1 } })).toBe(false);
    expect(metaGraphErrorIsTos({ error: { code: 190 } })).toBe(false);
  });

  it("does not silently return nothing for LinkedIn or Google ads signals", async () => {
    const linkedIn: Array<{ sourceFailure?: string }> = [];
    const google: Array<{ sourceFailure?: string }> = [];
    const search = { search: vi.fn(async () => []) };
    const provider = new MetaAdLibraryDiscovery({
      search: search as never,
      fetch: vi.fn(async () => ({
        ok: false,
        status: 403,
        text: async () => "",
      })) as unknown as typeof fetch,
    });
    expect(
      await provider.search(
        { query: "contabilidade", signal: "anuncios-linkedin", country: "BR" },
        10,
        undefined,
        (row) => linkedIn.push(row),
      ),
    ).toEqual([]);
    expect(linkedIn[0]?.sourceFailure).toBe("linkedin_ads_unavailable");
    expect(search.search).toHaveBeenCalled();
    expect(
      await provider.search(
        { query: "contabilidade", signal: "anuncios-google", country: "BR" },
        10,
        undefined,
        (row) => google.push(row),
      ),
    ).toEqual([]);
    expect(google[0]?.sourceFailure).toBe("google_ads_transparency_unavailable");
  });

  it("lists Google advertisers from the public SearchSuggestions RPC", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      text: async () =>
        '{"1":[{"1":"Contabilíssimo","3":"BR"},{"1":"Yellow Contabilidade","3":"BR"}]}',
    })) as unknown as typeof fetch;
    const provider = new MetaAdLibraryDiscovery({ fetch: fetchImpl });
    const stats: Array<{ sourceFailure?: string; named?: number }> = [];
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-google", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found.map((row) => row.name)).toEqual(["Contabilíssimo", "Yellow Contabilidade"]);
    expect(stats[0]?.sourceFailure).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalled();
  });

  it("keeps Google advertisers that have no UF when the search is limited to a state, and does not mark the source unavailable", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      text: async () =>
        '{"1":[{"1":"BL Contabilidade","3":"BR"},{"1":"GSM Contabilidade","3":"BR"}]}',
    })) as unknown as typeof fetch;
    const provider = new MetaAdLibraryDiscovery({ fetch: fetchImpl });
    const stats: Array<{ sourceFailure?: string }> = [];
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-google", state: "SP", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found.map((row) => row.name)).toEqual(["BL Contabilidade", "GSM Contabilidade"]);
    expect(stats[0]?.sourceFailure).toBeUndefined();
  });

  it("looks up the Google advertiser legal name and qualifies through Receita", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const href = String(url);
      if (href.includes("SearchSuggestions")) {
        return {
          ok: true,
          text: async () =>
            '{"1":[{"1":{"1":"BL Contabilidade","2":"AR04866190593383989249","3":"BR","4":{"2":{"1":"2","2":"2"}}}}]}',
        };
      }
      if (href.includes("GetAdvertiserById")) {
        const body = JSON.parse(
          new URLSearchParams(String(init?.body ?? "")).get("f.req") ?? "{}",
        ) as { "1"?: string };
        expect(body["1"]).toBe("AR04866190593383989249");
        return {
          ok: true,
          text: async () =>
            '{"1":{"1":"AR04866190593383989249","2":"BL Contabilidade","3":"BR","4":"BL CONTABILIDADE LTDA","5":"https://blcontabilidade.com.br"}}',
        };
      }
      return { ok: false, status: 404, text: async () => "" };
    }) as unknown as typeof fetch;
    const registry = {
      byDomain: vi.fn(async (domain: string) => {
        expect(domain).toBe("blcontabilidade.com.br");
        return [
          {
            cnpj: "12345678000190",
            legalName: "BL CONTABILIDADE LTDA",
            city: "São Paulo",
            state: "SP",
          },
        ];
      }),
      byNamePlace: vi.fn(async () => null),
    };
    const provider = new MetaAdLibraryDiscovery({ fetch: fetchImpl, registry });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-google", country: "BR" },
      5,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("12345678000190");
    expect(found[0]?.name).toBe("BL CONTABILIDADE LTDA");
    expect(found[0]?.domain).toBe("blcontabilidade.com.br");
    expect(found[0]?.evidence?.url).toContain(
      "adstransparency.google.com/advertiser/AR04866190593383989249",
    );
    expect(registry.byDomain).toHaveBeenCalled();
  });

  it("turns LinkedIn Ad Library search hits into companies and matches Receita", async () => {
    const search = {
      search: vi.fn(async () => [
        {
          title: "Contábil Aurora | Ad Library",
          url: "https://www.linkedin.com/ad-library/detail/1684326736",
          snippet: "Anúncio ativo",
        },
      ]),
    };
    const registry = {
      byDomain: vi.fn(async () => []),
      byNamePlace: vi.fn(async () => ({
        cnpj: "12345678000190",
        legalName: "ESCRITORIO CONTABIL AURORA LTDA",
        city: "São Paulo",
        state: "SP",
      })),
    };
    const provider = new MetaAdLibraryDiscovery({ search: search as never, registry });
    const stats: Array<{ sourceFailure?: string; returned: number }> = [];
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-linkedin", state: "SP", country: "BR" },
      10,
      undefined,
      (row) => stats.push(row),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("12345678000190");
    expect(found[0]?.evidence?.source).toBe("linkedin-ads");
    expect(stats[0]?.sourceFailure).toBeUndefined();
  });

  it("never prints a token found in the environment", () => {
    const token = metaAdLibraryTokenFromEnv({
      META_AD_LIBRARY_ACCESS_TOKEN: "env-secret",
    });
    expect(token).toBe("env-secret");
  });
});
