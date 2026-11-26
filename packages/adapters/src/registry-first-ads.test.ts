import { describe, expect, it, vi } from "vitest";
import type { DiscoveryCriteria } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import {
  adsCheckPriority,
  advertiserMatchesCompany,
  cadastralCnaesForAds,
  createRegistryFirstAdsDiscovery,
  distinctiveAdsToken,
  hasCadastralAdsCut,
  namesOf,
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
  it("infers CNAE 6920-6/01 and 6920-6/02 from an accounting query and treats Receita filters as a cadastral cut", () => {
    expect(cadastralCnaesForAds(accounting)).toEqual(["6920601", "6920602"]);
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
    expect(registryCriteria.cnaes).toEqual(["6920601", "6920602"]);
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

  it("maps razão social, nome fantasia and site domain into Ad Library queries and does not fall back after a Receita pool", async () => {
    const valorix = {
      name: "VALORIX CONTABILIDADE ONLINE",
      legalName: "VALORIX CONTABILIDADE E TECNOLOGIA LTDA",
      tradeName: "VALORIX CONTABILIDADE ONLINE",
      domain: "vallorcont.com.br",
      cnpj: "43489296000169",
      state: "PR",
      country: "BR",
    } satisfies FoundCompany;
    const registrySearch = vi.fn(async (_criteria: DiscoveryCriteria, limit: number, _onCost: unknown, _onStats: unknown, scope?: { hasEmailDomain?: boolean }) => {
      expect(limit).toBeGreaterThan(40);
      expect(scope?.hasEmailDomain).toBe(true);
      return [valorix];
    });
    const keywordSearch = vi.fn(async () => [{ name: "should not run" }]);
    const search = {
      search: vi.fn(async (input: { query: string }) => {
        expect(input.query).toMatch(/site:facebook.com\/ads\/library/i);
        expect(
          /VALORIX|vallorcont/i.test(input.query),
        ).toBe(true);
        return [
          {
            url: "https://www.facebook.com/ads/library/?id=27558326500495522",
            title: "Valorix Contabilidade Online",
            snippet: "Anúncios ativos",
          },
        ];
      }),
    };
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      search,
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-meta", openedFrom: "2020-01-01", mei: false, state: "PR", country: "BR" },
      5,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("43489296000169");
    expect(found[0]?.evidence?.url).toContain("facebook.com/ads/library");
    expect(keywordSearch).not.toHaveBeenCalled();
  });

  it("does not fall back to the keyword actor when the Receita pool has no Meta match", async () => {
    const registrySearch = vi.fn(async () => [
      { name: "Alguma Contabilidade", cnpj: "11222333000181", state: "PR", country: "BR" },
    ]);
    const keywordSearch = vi.fn(async () => [{ name: "From keywords" }]);
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      search: { search: async () => [] },
    });
    const found = await provider.search(
      { query: "contabilidade", signal: "anuncios-meta", openedFrom: "2020-01-01", mei: false, country: "BR" },
      5,
    );
    expect(found).toEqual([]);
    expect(keywordSearch).not.toHaveBeenCalled();
  });
});

describe("ads name priority", () => {
  it("scores a branded firm with a site above a generic name, and matches page names fuzzily", () => {
    const valorix: FoundCompany = {
      name: "VALORIX CONTABILIDADE ONLINE",
      legalName: "VALORIX CONTABILIDADE E TECNOLOGIA LTDA",
      tradeName: "VALORIX CONTABILIDADE ONLINE",
      domain: "vallorcont.com.br",
    };
    const generic: FoundCompany = { name: "SILVA CONTABILIDADE LTDA" };
    expect(distinctiveAdsToken(valorix)).toBe("valorix");
    expect(adsCheckPriority(valorix)).toBeGreaterThan(adsCheckPriority(generic));
    expect(namesOf(valorix)).toEqual(
      expect.arrayContaining(["VALORIX CONTABILIDADE ONLINE", "VALORIX CONTABILIDADE E TECNOLOGIA LTDA"]),
    );
    expect(advertiserMatchesCompany("Valorix Contabilidade Online", namesOf(valorix))).toBe(true);
    expect(advertiserMatchesCompany("Contatise", ["CONTATISE CONSULTORIA E CONTABILIDADE LTDA", "CONTATISE CONSULTORIA"])).toBe(true);
  });
});
