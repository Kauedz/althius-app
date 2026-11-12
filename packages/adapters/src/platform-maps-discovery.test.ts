import type { CnpjBaseResult } from "@althius/db";
import { describe, expect, it } from "vitest";
import type { FoundCompany } from "./discovery-provider.js";
import {
  companyOfMapRow,
  describedOnly,
  type MapSource,
  MapsFirstDiscovery,
  mapCities,
  mapQuery,
  matchScore,
  needsMap,
  registryPhone,
} from "./platform-maps-discovery.js";

const row = (patch: Partial<CnpjBaseResult>): CnpjBaseResult => ({
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: null,
  openedAt: "2019-05-02",
  mainCnae: "6911701",
  secondaryCnaes: [],
  state: "SP",
  cityCode: "7107",
  street: "RUA A",
  number: "10",
  complement: null,
  district: "CENTRO",
  districtKey: "centro",
  postalCode: "01001000",
  phone: null,
  cityName: "SAO PAULO",
  legalName: "SILVA E SOUZA ADVOGADOS",
  size: "01",
  capital: 1000,
  simples: true,
  mei: false,
  ...patch,
});

const place = (patch: Partial<FoundCompany> & { phone?: string }): FoundCompany => {
  const { phone, ...rest } = patch;
  return {
    name: "Escritório",
    city: "São Paulo",
    state: "SP",
    country: "BR",
    location: { city: "São Paulo", state: "SP" },
    profile: { ...(phone ? { phone } : {}), rating: 4.6, reviews: 30 },
    ...rest,
  };
};

function discovery(places: FoundCompany[], rows: CnpjBaseResult[], known: string[] = []) {
  const asked: Parameters<MapSource>[0][] = [];
  const map: MapSource = async (request) => {
    asked.push(request);
    return places;
  };
  const prisma = {
    $queryRaw: async () => rows,
    $executeRaw: async () => 0,
    discoveryCandidate: {
      findMany: async () => known.map((cnpjRoot) => ({ cnpjRoot })),
    },
    discoveryExclusion: { findMany: async () => [] },
    targetAccount: { findMany: async () => [] },
  };
  return { provider: new MapsFirstDiscovery({ prisma: prisma as never, map }), asked };
}

describe("what only a map answers", () => {
  it("is a site or a rating; a phone alone the registry has too", () => {
    expect(needsMap({ country: "BR", hasWebsite: true })).toBe(true);
    expect(needsMap({ country: "BR", minRating: 4 })).toBe(true);
    expect(needsMap({ country: "BR", hasPhone: true })).toBe(false);
  });
});

describe("a search told only in words", () => {
  it("is the map's; a code, a segment or a signal go their own way", () => {
    expect(describedOnly({ country: "BR", query: "escritórios de advocacia" })).toBe(true);
    expect(describedOnly({ country: "BR", query: "advocacia", cnaes: ["6911701"] })).toBe(false);
    expect(describedOnly({ country: "BR", query: "x", signal: "abertura-de-vagas" })).toBe(false);
    expect(describedOnly({ country: "BR", query: "x", via: "registry" })).toBe(false);
  });
});

describe("where the map looks", () => {
  it("in the cities named, each with its own state, and never in one left out", () => {
    expect(
      mapCities({
        country: "BR",
        cities: ["São Paulo - SP", "Rio de Janeiro - RJ", "Campinas"],
        excludeCities: ["Rio de Janeiro - RJ"],
      }),
    ).toEqual([{ name: "São Paulo", state: "SP" }]);
    expect(mapCities({ country: "BR", state: "MG", cities: ["Uberlândia"] })).toEqual([
      { name: "Uberlândia", state: "MG" },
    ]);
  });

  it("in the state's capital, or in the largest markets for all of Brazil", () => {
    expect(mapCities({ country: "BR", state: "PE" })).toEqual([{ name: "Recife", state: "PE" }]);
    expect(mapCities({ country: "BR" }).map((city) => city.state)).toContain("SP");
  });

  it("types the activity as people do, without the CNAE's legal tail", () => {
    expect(mapQuery({ country: "BR", query: "padarias" })).toBe("padarias");
    expect(mapQuery({ country: "BR", cnaes: ["6911701"] }).length).toBeGreaterThan(3);
  });
});

describe("a map listing", () => {
  it("reads the site, phone, rating, reviews and place", () => {
    const company = companyOfMapRow({
      title: "Silva & Souza Advogados",
      website: "https://www.silvasouza.adv.br/contato",
      phoneUnformatted: "+551133334444",
      totalScore: 4.8,
      reviewsCount: 52,
      city: "São Paulo",
      state: "São Paulo",
      categoryName: "Advogado",
      neighborhood: "Bela Vista",
      postalCode: "01310-100",
    });
    expect(company).toMatchObject({
      name: "Silva & Souza Advogados",
      domain: "silvasouza.adv.br",
      state: "SP",
      profile: { phone: "+551133334444", rating: 4.8, reviews: 52 },
      location: { district: "Bela Vista", postalCode: "01310100" },
    });
    expect(companyOfMapRow({ title: "Fechada", permanentlyClosed: true })).toBeNull();
  });

  it("keeps its phone as the registry does: DDD and number", () => {
    expect(registryPhone("+55 11 3333-4444")).toBe("1133334444");
    expect(registryPhone("(011) 98888-7777")).toBe("11988887777");
    expect(registryPhone("123")).toBeUndefined();
  });

  it("is told in the registry by the same phone, or by the same distinctive words", () => {
    const listed = place({ name: "Silva & Souza Advogados", phone: "+551133334444" });
    expect(
      matchScore(listed, row({ phone: "1133334444", legalName: "OUTRO NOME" })),
    ).toBeGreaterThan(2);
    expect(
      matchScore(listed, row({ legalName: "SILVA E SOUZA SOCIEDADE DE ADVOGADOS" })),
    ).toBeGreaterThan(1);
    expect(matchScore(listed, row({ legalName: "PEREIRA ADVOGADOS" }))).toBe(0);
  });
});

describe("a search that asks for a site", () => {
  const criteria = {
    country: "BR",
    cnaes: ["6911701"],
    cities: ["São Paulo - SP"],
    hasWebsite: true,
    sizes: ["me" as const],
  };

  it("keeps only businesses with a site that the registry confirms, with the registry's facts", async () => {
    const { provider, asked } = discovery(
      [
        place({
          name: "Silva & Souza Advogados",
          domain: "silvasouza.adv.br",
          phone: "+551133334444",
        }),
        place({ name: "Costa Advocacia", domain: "costa.adv.br" }),
        place({ name: "Sem Site Advogados", phone: "+551155556666" }),
      ],
      [
        row({ cnpj: "11222333000181", root: "11222333", phone: "1133334444" }),
        row({ cnpj: "44555666000199", root: "44555666", legalName: "COSTA ADVOCACIA LTDA" }),
      ],
    );
    const found = await provider.search(criteria, 10, undefined, undefined, { spaceId: "ws" });
    expect(asked[0]).toMatchObject({ city: { name: "São Paulo", state: "SP" } });
    expect(found.map((company) => [company.name, company.cnpj, company.domain])).toEqual([
      ["Silva & Souza Advogados", "11222333000181", "silvasouza.adv.br"],
      // Told by its name: the same distinctive word, in the same city and activity.
      ["Costa Advocacia", "44555666000199", "costa.adv.br"],
    ]);
    expect(found[0]?.profile).toMatchObject({ size: "me", rating: 4.6, cnae: { code: "6911701" } });
  });

  it("drops a business the registry cannot confirm when registry facts were asked", async () => {
    const { provider } = discovery([place({ name: "Desconhecido Ltda", domain: "x.com.br" })], []);
    expect(await provider.search(criteria, 10, undefined, undefined, { spaceId: "ws" })).toEqual(
      [],
    );
  });

  it("keeps a business with a site when nothing of the registry was asked", async () => {
    const { provider } = discovery(
      [place({ name: "Padaria Pão Bom", domain: "paobom.com.br" })],
      [],
    );
    const found = await provider.search(
      { country: "BR", query: "padarias", cities: ["São Paulo - SP"], hasWebsite: true },
      10,
      undefined,
      undefined,
      { spaceId: "ws" },
    );
    expect(found.map((company) => company.domain)).toEqual(["paobom.com.br"]);
  });

  it("leaves out a company the workspace already has", async () => {
    const { provider } = discovery(
      [place({ name: "Silva & Souza Advogados", domain: "s.adv.br", phone: "+551133334444" })],
      [row({ root: "11222333", phone: "1133334444" })],
      ["11222333"],
    );
    expect(
      await provider.search({ ...criteria, sizes: [] }, 10, undefined, undefined, {
        spaceId: "ws",
      }),
    ).toEqual([]);
  });
});
