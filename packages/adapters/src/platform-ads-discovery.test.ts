import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import {
  adsLibraryUrl,
  adsQueriesOf,
  adsQueryOf,
  companyOfMetaAd,
  PlatformAdsDiscovery,
} from "./platform-ads-discovery.js";

const baseRow = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: "TRANSLOG",
  openedAt: "2015-01-01",
  mainCnae: "4930202",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "6291",
  street: null,
  number: null,
  complement: null,
  district: null,
  districtKey: null,
  postalCode: null,
  phone: null,
  cityName: "CAMPINAS",
  legalName: "TRANSLOG TRANSPORTES LTDA",
  size: "03",
  capital: null,
  simples: false,
  mei: false,
  ...patch,
});

const ad = (page: string, extra: Record<string, unknown> = {}) => ({
  pageID: `page-${page}`,
  adArchiveID: `arch-${page}`,
  startDateFormatted: "2026-10-20T07:00:00.000Z",
  isActive: true,
  snapshot: {
    pageName: page,
    title: `Fretes com ${page}`,
    body: { text: "Fale com João no (11) 99999-0000" },
    linkUrl: "https://www.translog.example/fretes",
    ...extra,
  },
});

function ads(rows: unknown[], base: CnpjBaseResult[]) {
  const fetcher = vi.fn(async (_url: unknown, _init?: unknown) => Response.json(rows));
  const prisma = {
    $queryRaw: async () => base,
    $executeRaw: async () => 0,
    discoveryCandidate: { findMany: async () => [] },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  const provider = new PlatformAdsDiscovery({
    prisma: prisma as never,
    token: async () => "fake-token",
    fetcher: fetcher as never,
  });
  return { provider, fetcher };
}

describe("an ad of the Meta ads library as a company", () => {
  it("keeps the advertiser, its own site, the ad's headline and page, and the day it started", () => {
    expect(companyOfMetaAd(ad("Translog"), "anuncios-meta")).toEqual({
      name: "Translog",
      domain: "translog.example",
      country: "BR",
      evidence: {
        typeId: "anuncios-meta",
        phrase: "Fretes com Translog",
        source: "anuncios",
        url: "https://www.facebook.com/ads/library/?id=arch-Translog",
        publishedAt: "2026-10-20T07:00:00.000Z",
      },
    });
  });

  it("never keeps the ad's text, which can name a person or carry a phone", () => {
    const company = companyOfMetaAd(
      ad("Translog", { title: undefined, linkUrl: "https://wa.me/5511999990000" }),
      "anuncios-meta",
    );
    expect(company?.evidence?.phrase).toBe("Anúncio ativo na Meta");
    expect(JSON.stringify(company)).not.toContain("João");
    expect(company?.domain).toBeUndefined();
  });

  it("drops an ad with no advertiser", () => {
    expect(companyOfMetaAd({ snapshot: { title: "x" } }, "anuncios-meta")).toBeNull();
    expect(companyOfMetaAd(null, "anuncios-meta")).toBeNull();
  });

  it("searches the ads running in Brazil now for the words", () => {
    const url = new URL(adsLibraryUrl("serviços advocatícios"));
    expect(url.searchParams.get("q")).toBe("serviços advocatícios");
    expect(url.searchParams.get("country")).toBe("BR");
    expect(url.searchParams.get("active_status")).toBe("active");
  });
});

describe("companies running ads, through the platform's ads search", () => {
  const criteria = {
    country: "BR" as const,
    signal: "anuncios-meta",
    query: "transportadora de cargas",
    // With the activity named, the registry tells the company by its name among those of that activity.
    cnaes: ["4930202"],
    state: "SP",
    city: "Campinas",
  };

  it("finds each advertiser once, told apart in the registry, with the ad as its evidence", async () => {
    const { provider, fetcher } = ads(
      [ad("Translog"), ad("Translog", { title: "Outro anúncio" })],
      [baseRow({})],
    );
    const costs: number[] = [];
    const found = await provider.search(criteria, 5, undefined, undefined, {
      spaceId: "ws",
      onProviderCost: (_provider, micros) => costs.push(micros),
    });
    expect(fetcher).toHaveBeenCalledOnce();
    const [requestUrl, requestInit] = fetcher.mock.calls[0] as [string, { body: string }];
    expect(requestUrl).toContain("curious_coder~facebook-ads-library-scraper");
    expect(requestUrl).toContain("build=nBL14crQOGdlaI8bp");
    const body = JSON.parse(String(requestInit.body));
    expect(body).toMatchObject({
      scrapeAdDetails: false,
      "scrapePageAds.activeStatus": "active",
      "scrapePageAds.countryCode": "BR",
    });
    expect(new URL(body.urls[0].url).searchParams.get("q")).toBe("transportadora de cargas");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      name: "Translog",
      cnpj: "11222333000181",
      evidence: { typeId: "anuncios-meta", phrase: "Fretes com Translog", source: "anuncios" },
    });
    // Two ads were listed and billed at curious_coder rate ($0.00075/ad), whatever the advertisers.
    expect(costs).toEqual([2 * 750]);
  });

  it("leaves out an advertiser the registry does not have in the city, and says why", async () => {
    const { provider } = ads([ad("Desconhecida")], []);
    const stats: unknown[] = [];
    const found = await provider.search(criteria, 5, undefined, (value) => stats.push(value), {
      spaceId: "ws",
    });
    expect(found).toEqual([]);
    expect(stats[0]).toMatchObject({
      returned: 1,
      named: 1,
      inPlace: 0,
      left: { not_in_registry: 1 },
    });
  });

  it("applies the registry's filters to the advertiser", async () => {
    const { provider } = ads([ad("Translog")], [baseRow({ size: "05" })]);
    const found = await provider.search({ ...criteria, sizes: ["epp"] }, 5, undefined, undefined, {
      spaceId: "ws",
    });
    expect(found).toEqual([]);
  });

  it("asks nothing without the activity named, and says it is not set up without the platform's key", async () => {
    const { provider, fetcher } = ads([], []);
    expect(await provider.search({ country: "BR", signal: "anuncios-meta" }, 5)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    const keyless = new PlatformAdsDiscovery({ prisma: {} as never, token: async () => undefined });
    await expect(keyless.search(criteria, 5)).rejects.toThrow("not set up");
  });

  it("uses commercial segment terms instead of bureaucratic CNAE prose and accepts segment without explicit query", async () => {
    expect(adsQueryOf({ country: "BR", cnaes: ["6204000", "6202300"] })).toContain("software");
    expect(adsQueryOf({ country: "BR", segment: "legal" })).toBe("advocacia");
    const { provider, fetcher } = ads(
      [ad("Silva & Souza Advogados")],
      [
        baseRow({
          tradeName: "SILVA SOUZA",
          legalName: "SILVA E SOUZA ADVOGADOS ASSOCIADOS",
          mainCnae: "6911701",
          state: "PR",
          cityName: "LONDRINA",
        }),
      ],
    );
    const found = await provider.search(
      { country: "BR", signal: "anuncios-meta", segment: "legal" },
      5,
      undefined,
      undefined,
      { spaceId: "ws" },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("11222333000181");
  });

  it("fans out concise 1-to-2-word startUrls across distinct CNAEs and scales resultsLimit when registry filters narrow results", async () => {
    const queries = adsQueriesOf({ country: "BR", cnaes: ["6201501", "6920601"] });
    expect(queries).toEqual(["software", "contabilidade", "sistema erp", "bpo financeiro"]);
    for (const q of queries) {
      expect(q.split(/\s+/).length).toBeLessThanOrEqual(2);
    }

    const { provider, fetcher } = ads(
      [
        ad("Contabilizei", { linkUrl: "https://wa.me/5511999990000" }),
        ad("Ploomes", { linkUrl: "https://ploomes.example" }),
      ],
      [
        baseRow({
          cnpj: "22333444000155",
          root: "22333444",
          tradeName: null,
          legalName: "CONTABILIZEI CONTABILIDADE LTDA",
          mainCnae: "6920601",
          size: "05",
        }),
        baseRow({
          cnpj: "33444555000166",
          root: "33444555",
          tradeName: "PLOOMES",
          legalName: "PLOOMES SOFTWARE LTDA",
          mainCnae: "6201501",
          size: "03",
        }),
      ],
    );

    const found = await provider.search(
      {
        country: "BR",
        signal: "anuncios-meta",
        cnaes: ["6201501", "6920601"],
        sizes: ["epp", "demais"],
      },
      10,
      undefined,
      undefined,
      { spaceId: "ws", target: 10 },
    );

    expect(fetcher).toHaveBeenCalledOnce();
    const init = fetcher.mock.calls[0]?.[1] as { body: string };
    const body = JSON.parse(String(init.body));
    const urlQueries = (body.urls as { url: string }[]).map((item) =>
      new URL(item.url).searchParams.get("q"),
    );
    expect(urlQueries).toEqual(["software", "contabilidade", "sistema erp", "bpo financeiro"]);
    expect(body.count).toBe(25);
    expect(found.map((company) => company.cnpj)).toEqual(["33444555000166", "22333444000155"]);
  });

  it("never accepts a candidate with only a domain when the Federal Revenue has no matching CNPJ", async () => {
    const { provider } = ads(
      [ad("Empresa Sem Receita", { linkUrl: "https://semreceita.example" })],
      [],
    );
    const found = await provider.search(
      { country: "BR", signal: "anuncios-meta", query: "software" },
      5,
      undefined,
      undefined,
      { spaceId: "ws" },
    );
    expect(found).toEqual([]);
  });
});
