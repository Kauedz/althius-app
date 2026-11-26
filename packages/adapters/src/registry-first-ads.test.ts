import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiscoveryCriteria } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import {
  ACCOUNTING_SEGMENT_KEYWORDS,
  adsCheckPriority,
  advertiserMatchesCompany,
  advertiserOfMetaAd,
  cadastralCnaesForAds,
  createRegistryFirstAdsDiscovery,
  dedupeAdvertisersByPage,
  distinctiveAdsToken,
  hasCadastralAdsCut,
  joinAdvertiserToPool,
  namesOf,
  normalizeJoinDomain,
  segmentKeywordsForAds,
  clearMemorySegmentAdsCache,
  searchDeadlineAt,
  type SegmentAdvertiser,
} from "./registry-first-ads.js";

beforeEach(() => {
  clearMemorySegmentAdsCache();
});

const accounting: DiscoveryCriteria = {
  query: "contabilidade",
  signal: "anuncios-meta",
  openedFrom: "2020-01-01",
  mei: false,
  minRating: 4.5,
  country: "BR",
};

const valorix: FoundCompany = {
  name: "VALORIX CONTABILIDADE ONLINE",
  legalName: "VALORIX CONTABILIDADE E TECNOLOGIA LTDA",
  tradeName: "VALORIX CONTABILIDADE ONLINE",
  domain: "vallorcont.com.br",
  cnpj: "43489296000169",
  state: "PR",
  country: "BR",
};

const contatise: FoundCompany = {
  name: "CONTATISE CONSULTORIA",
  legalName: "CONTATISE CONSULTORIA E CONTABILIDADE LTDA",
  tradeName: "CONTATISE CONSULTORIA",
  domain: "contatise.com.br",
  cnpj: "42924842000180",
  state: "BA",
  country: "BR",
};

function advertiser(partial: SegmentAdvertiser): SegmentAdvertiser {
  return partial;
}

describe("cadastral ads cut", () => {
  it("infers CNAE 6920-6/01 and 6920-6/02 from an accounting query and treats Receita filters as a cadastral cut", () => {
    expect(cadastralCnaesForAds(accounting)).toEqual(["6920601", "6920602"]);
    expect(hasCadastralAdsCut(accounting)).toBe(true);
    expect(hasCadastralAdsCut({ query: "contabilidade", signal: "anuncios-meta", country: "BR" })).toBe(true);
    expect(hasCadastralAdsCut({ query: "software", signal: "anuncios-meta", country: "BR" })).toBe(false);
  });

  it("lists the accounting segment keywords used for the Meta Ad Library pull", () => {
    expect(segmentKeywordsForAds(accounting)).toEqual([...ACCOUNTING_SEGMENT_KEYWORDS]);
    expect(ACCOUNTING_SEGMENT_KEYWORDS).toEqual([
      "contabilidade online",
      "contabilidade",
      "escritório contábil",
      "contador",
      "abrir empresa",
      "abrir CNPJ",
    ]);
  });

  it("matches an advertiser to the legal or trade name", () => {
    expect(advertiserMatchesCompany("Yellow Contabilidade", ["YELLOW CONTABILIDADE LTDA", "Yellow"])).toBe(true);
    expect(advertiserMatchesCompany("Contabilizei", ["YELLOW CONTABILIDADE LTDA"])).toBe(false);
  });
});

describe("segment advertiser mapping and join", () => {
  it("captures page name, page URL, landing domains and the Ad Library URL, and dedupes by page id", () => {
    const row = {
      ad_archive_id: "27558326500495522",
      page_id: "111",
      snapshot: {
        page_name: "Valorix Contabilidade Online",
        page_id: "111",
        page_profile_uri: "https://www.facebook.com/valorixcont",
        title: "Abra sua empresa",
        cards: [{ link_url: "https://www.vallorcont.com.br/abrir" }],
      },
    };
    const mapped = advertiserOfMetaAd(row);
    expect(mapped).toMatchObject({
      name: "Valorix Contabilidade Online",
      pageId: "111",
      pageUrl: "https://www.facebook.com/valorixcont",
      domains: ["vallorcont.com.br"],
      adLibraryUrl: "https://www.facebook.com/ads/library/?id=27558326500495522",
    });
    const duped = dedupeAdvertisersByPage([
      mapped!,
      {
        name: "Valorix",
        pageId: "111",
        domains: ["valorix.com.br"],
        adLibraryUrl: "https://www.facebook.com/ads/library/?id=other",
      },
    ]);
    expect(duped).toHaveLength(1);
    expect(duped[0]?.domains).toEqual(["vallorcont.com.br", "valorix.com.br"]);
    expect(duped[0]?.adLibraryUrl).toContain("27558326500495522");
  });

  it("joins by normalized domain first, then by razão social or fantasia", () => {
    const claimed = new Set<string>();
    const index = new Map<string, FoundCompany[]>([["vallorcont.com.br", [valorix]]]);
    const byDomain = joinAdvertiserToPool(
      advertiser({
        name: "Some Other Page",
        domains: ["https://VallorCont.com.br/lp"],
        adLibraryUrl: "https://www.facebook.com/ads/library/?id=1",
      }),
      [valorix, contatise],
      index,
      claimed,
      "BR",
    );
    expect(byDomain?.cnpj).toBe("43489296000169");
    expect(byDomain?.evidence?.url).toContain("facebook.com/ads/library/?id=1");
    claimed.add("43489296000169");

    const byName = joinAdvertiserToPool(
      advertiser({
        name: "Contatise",
        domains: ["instagram-cdn.example"],
        adLibraryUrl: "https://www.facebook.com/ads/library/?id=879309505037260",
      }),
      [valorix, contatise],
      index,
      claimed,
      "BR",
    );
    expect(byName?.cnpj).toBe("42924842000180");
    expect(normalizeJoinDomain("https://www.vallorcont.com.br/x")).toBe("vallorcont.com.br");
  });
});

describe("createRegistryFirstAdsDiscovery", () => {
  it("joins the segment pull to the Receita pool and skips the keyword path", async () => {
    const registrySearch = vi.fn(async () => [valorix, contatise] satisfies FoundCompany[]);
    const keywordSearch = vi.fn(async () => [{ name: "should not run" }]);
    const pullSegmentAds = vi.fn(async () => ({
      advertisers: [
        advertiser({
          name: "Valorix Contabilidade Online",
          pageId: "1",
          domains: ["vallorcont.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=27558326500495522",
        }),
        advertiser({
          name: "Contatise",
          pageId: "2",
          domains: ["contatise.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=879309505037260",
        }),
      ],
      costUsd: 0,
      complete: true,
    }));
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      pullSegmentAds,
    });
    const found = await provider.search(accounting, 5);
    expect(found.map((row) => row.cnpj)).toEqual(["43489296000169", "42924842000180"]);
    expect(found[0]?.evidence?.url).toContain("27558326500495522");
    expect(keywordSearch).not.toHaveBeenCalled();
    expect(pullSegmentAds).toHaveBeenCalled();
    const pulled = pullSegmentAds.mock.calls[0]?.[0];
    expect(pulled?.keywords).toEqual([...ACCOUNTING_SEGMENT_KEYWORDS]);
    expect(pulled?.perTerm).toBe(250);
    const registryCriteria = registrySearch.mock.calls[0]?.[0] as DiscoveryCriteria;
    expect(registryCriteria.signal).toBeUndefined();
    expect(registryCriteria.cnaes).toEqual(["6920601", "6920602"]);
  });

  it("sends unmatched advertisers to review and reuses the 24h segment cache", async () => {
    const registrySearch = vi.fn(async () => [valorix] satisfies FoundCompany[]);
    const keywordSearch = vi.fn(async () => [{ name: "should not run" }]);
    const pullSegmentAds = vi.fn(async () => ({
      advertisers: [
        advertiser({
          name: "Valorix Contabilidade Online",
          pageId: "1",
          domains: ["vallorcont.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=27558326500495522",
        }),
        advertiser({
          name: "Studio Aleatório",
          pageId: "99",
          domains: ["studioaleatorio.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=99",
        }),
      ],
      costUsd: 0.1,
      complete: true,
    }));
    const onFound = vi.fn(async () => undefined);
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      pullSegmentAds,
    });
    const first = await provider.search(
      { ...accounting, state: "PR" },
      5,
      undefined,
      undefined,
      { spaceId: "s", onFound },
    );
    expect(first[0]?.cnpj).toBe("43489296000169");
    expect(first.some((row) => row.name === "Studio Aleatório" && !row.cnpj)).toBe(true);
    expect(onFound).toHaveBeenCalled();
    const second = await provider.search({ ...accounting, state: "BA" }, 5);
    expect(second[0]?.cnpj).toBe("43489296000169");
    expect(pullSegmentAds).toHaveBeenCalledTimes(1);
    expect(keywordSearch).not.toHaveBeenCalled();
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

  it("treats scope.deadlineMs as a remaining duration so the segment pull still runs", async () => {
    const registrySearch = vi.fn(async () => [valorix] satisfies FoundCompany[]);
    const pullSegmentAds = vi.fn(async () => ({
      advertisers: [
        advertiser({
          name: "Valorix Contabilidade Online",
          pageId: "1",
          domains: ["vallorcont.com.br"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=27558326500495522",
        }),
      ],
      costUsd: 0,
      complete: true,
    }));
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: async () => [] } as DiscoveryProvider,
      pullSegmentAds,
    });
    const now = Date.now();
    expect(searchDeadlineAt({ deadlineMs: 40_000 }, now)).toBe(now + 40_000);
    expect(searchDeadlineAt({ deadlineMs: now + 40_000 }, now)).toBe(now + 40_000);
    const found = await provider.search(
      { ...accounting, state: "PR" },
      5,
      undefined,
      undefined,
      { spaceId: "s", deadlineMs: 40_000 },
    );
    expect(pullSegmentAds).toHaveBeenCalled();
    expect(found[0]?.cnpj).toBe("43489296000169");
  });


  it("joins a fresh segment index without a live pull", async () => {
    const registrySearch = vi.fn(async () => [valorix] satisfies FoundCompany[]);
    const pullSegmentAds = vi.fn(async () => ({ advertisers: [], costUsd: 0, complete: true }));
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: async () => [] } as DiscoveryProvider,
      pullSegmentAds,
      index: {
        load: async () => ({
          fresh: true,
          advertisers: [
            {
              name: "Valorix Contabilidade Online",
              pageId: "1",
              domains: ["vallorcont.com.br"],
              adLibraryUrl: "https://www.facebook.com/ads/library/?id=27558326500495522",
            },
          ],
        }),
      },
    });
    const found = await provider.search({ ...accounting, state: "PR" }, 5);
    expect(found[0]?.cnpj).toBe("43489296000169");
    expect(pullSegmentAds).not.toHaveBeenCalled();
  });

  it("does not fall back to the keyword actor when the Receita pool has no Meta match", async () => {
    const registrySearch = vi.fn(async () => [
      { name: "Alguma Contabilidade", cnpj: "11222333000181", state: "PR", country: "BR" },
    ]);
    const keywordSearch = vi.fn(async () => [{ name: "From keywords" }]);
    const provider = createRegistryFirstAdsDiscovery({
      registryBase: { covers: async () => true, search: registrySearch },
      keywordAds: { search: keywordSearch } as DiscoveryProvider,
      pullSegmentAds: async () => ({ advertisers: [], costUsd: 0, complete: true }),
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
