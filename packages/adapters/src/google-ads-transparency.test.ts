import { describe, expect, it, vi } from "vitest";
import {
  advertisersFromSearchSuggestions,
  cnpjDigitsOf,
  detailsFromAdvertiserLookup,
  GOOGLE_ADS_ADVERTISER_URL,
  googleAdsAdvertiserBody,
  googleAdsSuggestionsBody,
  GOOGLE_ADS_SUGGESTIONS_URL,
  lookupGoogleAdvertiserById,
  mergeGoogleAdvertiser,
  searchGoogleAdsSuggestions,
} from "./google-ads-transparency.js";

describe("Google Ads Transparency SearchSuggestions", () => {
  it("encodes the public unauthenticated body without a region field", () => {
    const body = googleAdsSuggestionsBody("contabilidade", 15);
    const parsed = JSON.parse(new URLSearchParams(body).get("f.req") ?? "{}") as Record<string, unknown>;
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
        text: async () =>
          `)]}'\n{"1":[{"1":"Pjotei","3":"BR"},{"1":"Alldax","3":"BR"}]}`,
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
