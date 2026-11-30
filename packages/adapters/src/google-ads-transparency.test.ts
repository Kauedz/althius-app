import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  advertisersFromSearchSuggestions,
  clearGoogleAdsTransparencyCache,
  cnpjDigitsOf,
  detailsFromAdvertiserLookup,
  GOOGLE_ADS_ADVERTISER_URL,
  GOOGLE_ADS_SUGGESTIONS_URL,
  googleAdsAdvertiserBody,
  googleAdsSuggestionsBody,
  lookupGoogleAdvertiserById,
  mergeGoogleAdvertiser,
  searchGoogleAdsSuggestions,
} from "./google-ads-transparency.js";

beforeEach(() => {
  clearGoogleAdsTransparencyCache();
});

describe("Google Ads Transparency SearchSuggestions", () => {
  it("encodes the public unauthenticated body without a region field", () => {
    const body = googleAdsSuggestionsBody("contabilidade", 15);
    const parsed = JSON.parse(new URLSearchParams(body).get("f.req") ?? "{}") as Record<
      string,
      unknown
    >;
    expect(parsed).toEqual({ "1": "contabilidade", "2": 15, "3": 15, "5": { "1": 1 } });
    expect(body).not.toMatch(/"7"/);
  });

  it("keeps BR advertisers from a numbered protobuf-JSON payload", () => {
    const rows = advertisersFromSearchSuggestions(
      {
        "1": [
          { "1": "Contabilíssimo", "3": "BR" },
          { "1": "Foreign Ads Co", "3": "US" },
          { "1": "Yellow Contabilidade", "3": "BR" },
        ],
      },
      "BR",
    );
    expect(rows.map((row) => row.name)).toEqual(["Contabilíssimo", "Yellow Contabilidade"]);
  });

  it("posts to the public RPC and parses the reply", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe(GOOGLE_ADS_SUGGESTIONS_URL);
      expect(init.method).toBe("POST");
      return {
        ok: true,
        text: async () => `)]}'\n{"1":[{"1":"Pjotei","3":"BR"},{"1":"Alldax","3":"BR"}]}`,
      };
    }) as unknown as typeof fetch;
    const rows = await searchGoogleAdsSuggestions({
      keyword: "contabilidade",
      country: "BR",
      fetchImpl,
    });
    expect(rows.map((row) => row.name)).toEqual(["Pjotei", "Alldax"]);
  });

  it("keeps the AR advertiser id from field 2 of the live protobuf-JSON shape", () => {
    const rows = advertisersFromSearchSuggestions(
      {
        "1": [
          {
            "1": {
              "1": "BL Contabilidade",
              "2": "AR04866190593383989249",
              "3": "BR",
              "4": { "2": { "1": "2", "2": "2" } },
            },
          },
          { "1": { "1": "Foreign Ads Co", "2": "AR00000000000000000001", "3": "US" } },
        ],
      },
      "BR",
    );
    expect(rows).toEqual([
      { name: "BL Contabilidade", country: "BR", advertiserId: "AR04866190593383989249" },
    ]);
  });
});

describe("Google Ads Transparency GetAdvertiserById", () => {
  it("reads a verified legal name, country and CNPJ from the lookup payload", () => {
    expect(cnpjDigitsOf("BL CONTABILIDADE LTDA - 12.345.678/0001-90")).toBe("12345678000190");
    const details = detailsFromAdvertiserLookup(
      {
        "1": {
          "1": "AR04866190593383989249",
          "2": "BL Contabilidade",
          "3": "BR",
          "4": "BL CONTABILIDADE LTDA",
          "5": "https://blcontabilidade.com.br",
          taxId: "12.345.678/0001-90",
        },
      },
      "AR04866190593383989249",
    );
    expect(details).toMatchObject({
      advertiserId: "AR04866190593383989249",
      name: "BL CONTABILIDADE LTDA",
      legalName: "BL CONTABILIDADE LTDA",
      country: "BR",
      website: "https://blcontabilidade.com.br",
      cnpj: "12345678000190",
    });
  });

  it("posts the advertiser id and merges legal-name details", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe(GOOGLE_ADS_ADVERTISER_URL);
      expect(init.method).toBe("POST");
      expect(JSON.parse(new URLSearchParams(init.body).get("f.req") ?? "{}")).toEqual({
        "1": "AR04866190593383989249",
      });
      return {
        ok: true,
        text: async () =>
          `)]}'\n{"1":{"1":"AR04866190593383989249","2":"BL Contabilidade","3":"BR","4":"BL CONTABILIDADE LTDA"}}`,
      };
    }) as unknown as typeof fetch;
    const details = await lookupGoogleAdvertiserById({
      advertiserId: "AR04866190593383989249",
      fetchImpl,
    });
    const merged = mergeGoogleAdvertiser(
      { name: "BL Contabilidade", country: "BR", advertiserId: "AR04866190593383989249" },
      details,
    );
    expect(merged.legalName).toBe("BL CONTABILIDADE LTDA");
    expect(merged.name).toBe("BL CONTABILIDADE LTDA");
  });
});

describe("Google Ads Transparency backoff and cache", () => {
  it("retries a 429, honors Retry-After, and caches a successful suggestions reply", async () => {
    const delay = vi.fn(async () => {});
    const fetchMock: ReturnType<typeof vi.fn> = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return {
          ok: false,
          status: 429,
          headers: { get: (name: string) => (name.toLowerCase() === "retry-after" ? "1" : null) },
          text: async () => "rate limited",
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => `)]}'\n{"1":[{"1":"Valorix","3":"BR"}]}`,
      };
    });
    const fetchImpl = fetchMock as unknown as typeof fetch;
    const rows = await searchGoogleAdsSuggestions({
      keyword: "contabilidade",
      country: "BR",
      fetchImpl,
      delay,
    });
    expect(rows.map((row) => row.name)).toEqual(["Valorix"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledWith(1000);

    const again = await searchGoogleAdsSuggestions({
      keyword: "contabilidade",
      country: "BR",
      fetchImpl,
      delay,
    });
    expect(again.map((row) => row.name)).toEqual(["Valorix"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("caches a 429 after retries so the next call does not hit the network", async () => {
    const delay = vi.fn(async () => {});
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 429,
      headers: { get: () => null },
      text: async () => "rate limited",
    })) as unknown as typeof fetch;
    await expect(
      searchGoogleAdsSuggestions({
        keyword: "escritorio",
        country: "BR",
        fetchImpl,
        delay,
      }),
    ).rejects.toThrow(/google_ads_transparency_429/);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    await expect(
      searchGoogleAdsSuggestions({
        keyword: "escritorio",
        country: "BR",
        fetchImpl,
        delay,
      }),
    ).rejects.toThrow(/google_ads_transparency_429/);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});
