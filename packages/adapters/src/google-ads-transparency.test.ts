import { describe, expect, it, vi } from "vitest";
import {
  advertisersFromSearchSuggestions,
  googleAdsSuggestionsBody,
  GOOGLE_ADS_SUGGESTIONS_URL,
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
});
