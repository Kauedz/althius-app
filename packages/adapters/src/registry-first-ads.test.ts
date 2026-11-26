import { describe, expect, it, vi } from "vitest";
import type { DiscoveryCriteria } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import {
  advertiserMatchesCompany,
  cadastralCnaesForAds,
  createRegistryFirstAdsDiscovery,
  hasCadastralAdsCut,
} from "./registry-first-ads.js";

const accounting: DiscoveryCriteria = {
  query: "contabilidade",
  signal: "anuncios-meta",
  openedFrom: "2020-01-01",
  mei: false,
  minRating: 4.5,
  country: "BR",
};

describe("cadastral ads cut", () => {
  it("infers CNAE 6920601 from an accounting query and treats Receita filters as a cadastral cut", () => {
    expect(cadastralCnaesForAds(accounting)).toEqual(["6920601"]);
    expect(hasCadastralAdsCut(accounting)).toBe(true);
    expect(hasCadastralAdsCut({ query: "contabilidade", signal: "anuncios-meta", country: "BR" })).toBe(true);
    expect(hasCadastralAdsCut({ query: "software", signal: "anuncios-meta", country: "BR" })).toBe(false);
  });

  it("matches an advertiser to the legal or trade name", () => {
    expect(advertiserMatchesCompany("Yellow Contabilidade", ["YELLOW CONTABILIDADE LTDA", "Yellow"])).toBe(true);
    expect(advertiserMatchesCompany("Contabilizei", ["YELLOW CONTABILIDADE LTDA"])).toBe(false);
  });
});

describe("createRegistryFirstAdsDiscovery", () => {
  it("starts from Receita, confirms Meta presence by name, and skips the keyword path", async () => {
    const registrySearch = vi.fn(async () => [
      { name: "Yellow Contabilidade", cnpj: "11222333000181", city: "São Paulo", state: "SP", country: "BR" },
    ] satisfies FoundCompany[]);
    const keywordSearch = vi.fn(async () => [{ name: "should not run" }]);
    const search = {
      search: vi.fn(async () => [
        {
          url: "https://www.facebook.com/ads/library/?q=Yellow%20Contabilidade&country=BR",
          title: "Yellow Contabilidade",
          snippet: "Anúncios ativos",
        },
      ]),
    };
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: {
        covers: async () => true,
        search: registrySearch,
      },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      search,
    });
    const found = await provider.search(accounting, 5);
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("Yellow Contabilidade");
    expect(found[0]?.cnpj).toBe("11222333000181");
    expect(found[0]?.evidence?.url).toContain("facebook.com/ads/library");
    expect(keywordSearch).not.toHaveBeenCalled();
    expect(registrySearch).toHaveBeenCalled();
    const registryCriteria = registrySearch.mock.calls[0]?.[0] as DiscoveryCriteria;
    expect(registryCriteria.signal).toBeUndefined();
    expect(registryCriteria.cnaes).toEqual(["6920601"]);
  });

  it("falls back to the keyword-first path when there is no cadastral cut", async () => {
    const registrySearch = vi.fn(async () => []);
    const keywordSearch = vi.fn(async () => [{ name: "From keywords" }]);
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
    });
    const found = await provider.search({ query: "software", signal: "anuncios-meta", country: "BR" }, 5);
    expect(found.map((row) => row.name)).toEqual(["From keywords"]);
    expect(registrySearch).not.toHaveBeenCalled();
    expect(keywordSearch).toHaveBeenCalled();
  });
});
