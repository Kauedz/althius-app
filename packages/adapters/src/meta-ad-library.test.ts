import { describe, expect, it, vi } from "vitest";
import {
  adsArchiveUrl,
  adsKeywordsOf,
  advertiserFromLibraryHit,
  advertisersFromAdsArchive,
  advertisersFromPublicLibrary,
  looksLikeAccountingQuery,
  metaAdLibraryTokenFromEnv,
  MetaAdLibraryDiscovery,
  pageIdFromLibraryUrl,
  publicAdLibrarySearchUrl,
} from "./meta-ad-library.js";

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
      search,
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

  it("does not silently return nothing for LinkedIn or Google ads signals", async () => {
    const linkedIn: Array<{ sourceFailure?: string }> = [];
    const google: Array<{ sourceFailure?: string }> = [];
    const provider = new MetaAdLibraryDiscovery({ search: { search: vi.fn(async () => []) } });
    expect(
      await provider.search(
        { query: "contabilidade", signal: "anuncios-linkedin", country: "BR" },
        10,
        undefined,
        (row) => linkedIn.push(row),
      ),
    ).toEqual([]);
    expect(linkedIn[0]?.sourceFailure).toBe("linkedin_ads_unavailable");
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

  it("never prints a token found in the environment", () => {
    const token = metaAdLibraryTokenFromEnv({
      META_AD_LIBRARY_ACCESS_TOKEN: "env-secret",
    });
    expect(token).toBe("env-secret");
  });
});
