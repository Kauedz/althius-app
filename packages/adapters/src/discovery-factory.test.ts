import type { DiscoveryCriteria } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { createAdsKeywordPath, withOpenSourceFallback } from "./discovery-factory.js";
import type { DiscoveryProvider } from "./discovery-provider.js";

describe("discovery fallback", () => {
  it("does not remove a required signal when its source fails", async () => {
    const sourceError = new Error("Meta Ads Library is unavailable");
    const primary: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw sourceError;
      }),
    };
    const fallback: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Unverified company" }]),
    };
    const provider = withOpenSourceFallback(primary, fallback);
    const criteria: DiscoveryCriteria = { country: "BR", signal: "anuncios-meta" };

    await expect(provider.search(criteria, 10)).rejects.toBe(sourceError);
    expect(primary.search).toHaveBeenCalledWith(criteria, 10, undefined, undefined, undefined);
    expect(fallback.search).not.toHaveBeenCalled();
  });

  it("keeps the existing fallback for searches without an external signal", async () => {
    const sourceError = new Error("Paid source is unavailable");
    const primary: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw sourceError;
      }),
    };
    const fallback: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Registry-confirmed company" }]),
    };
    const provider = withOpenSourceFallback(primary, fallback);
    const criteria: DiscoveryCriteria = { country: "BR", state: "SP", cnaes: ["6920601"] };
    const scope = { spaceId: "space-1", target: 10 };

    await expect(provider.search(criteria, 10, undefined, undefined, scope)).resolves.toEqual([
      { name: "Registry-confirmed company" },
    ]);
    expect(fallback.search).toHaveBeenCalledWith(criteria, 10, undefined, undefined, scope);
  });
});

describe("ads keyword path", () => {
  it("never calls Apify for Meta ads, routing directly to MetaAdLibraryDiscovery", async () => {
    const ads: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Meta direct hit" }]),
    };
    const apifyAdsMacro: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Apify hit" }]),
    };
    const path = createAdsKeywordPath({ ads, apifyAdsMacro });

    await expect(path.search({ country: "BR", signal: "anuncios-meta" }, 10)).resolves.toEqual([
      { name: "Meta direct hit" },
    ]);
    await expect(path.search({ country: "BR" }, 10)).resolves.toEqual([
      { name: "Meta direct hit" },
    ]);
    expect(apifyAdsMacro.search).not.toHaveBeenCalled();
    expect(ads.search).toHaveBeenCalledTimes(2);
  });

  it("keeps Apify fallback for Google Ads and LinkedIn Ads", async () => {
    const ads: DiscoveryProvider = {
      search: vi.fn(async () => []),
    };
    const apifyAdsMacro: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Apify non-meta hit" }]),
    };
    const path = createAdsKeywordPath({ ads, apifyAdsMacro });

    await expect(path.search({ country: "BR", signal: "anuncios-google" }, 10)).resolves.toEqual([
      { name: "Apify non-meta hit" },
    ]);
    await expect(path.search({ country: "BR", signal: "anuncios-linkedin" }, 10)).resolves.toEqual([
      { name: "Apify non-meta hit" },
    ]);
    expect(apifyAdsMacro.search).toHaveBeenCalledTimes(2);
  });
});
