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
  matchOf,
  matchScore,
  needsMap,
  otherMapQuery,
  phoneVariants,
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
    expect(asked[0]).toMatchObject({ places: [{ name: "São Paulo", state: "SP" }] });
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

describe("telling more map businesses in the registry", () => {
  it("knows a mobile with or without the ninth digit", () => {
    expect(phoneVariants("11988887777")).toEqual(["11988887777", "1188887777"]);
    expect(phoneVariants("1188887777")).toEqual(["1188887777", "11988887777"]);
    expect(phoneVariants("1133334444")).toEqual(["1133334444"]);
    const listed = place({ name: "Outro Nome", phone: "+5511988887777" });
    expect(matchOf(listed, row({ phone: "1188887777" }))).toMatchObject({
      method: "phone_variant",
    });
  });

  it("tells a business by its CEP and one distinctive word, or by its CEP and street number", () => {
    const listed = place({
      name: "Dra. Mariana Teixeira Advocacia Trabalhista",
      location: {
        city: "São Paulo",
        state: "SP",
        postalCode: "01310100",
        street: "Av. Paulista, 1000",
      },
    });
    expect(
      matchOf(
        listed,
        row({
          postalCode: "01310100",
          number: "900",
          legalName: "M TEIXEIRA SOCIEDADE INDIVIDUAL DE ADVOCACIA",
        }),
      ),
    ).toMatchObject({ method: "postal_code" });
    expect(
      matchOf(
        listed,
        row({ postalCode: "01310100", number: "1000", legalName: "TEIXEIRA ADVOGADOS" }),
      ),
    ).toMatchObject({ method: "address" });
    // The same building alone is not the same company.
    expect(
      matchScore(listed, row({ postalCode: "01310100", legalName: "PEREIRA ADVOGADOS" })),
    ).toBe(0);
  });

  it("tells a business by its site holding the registry's name", () => {
    const listed = place({ name: "Escritório Central", domain: "torressantiago.adv.br" });
    expect(
      matchOf(listed, row({ legalName: "TORRES E SANTIAGO ADVOGADOS ASSOCIADOS" })),
    ).toMatchObject({ method: "domain" });
    expect(matchScore(listed, row({ legalName: "TORRES CONTABILIDADE" }))).toBe(0);
  });

  it("keeps the original rules first, so what they told is counted apart", () => {
    const listed = place({ name: "Silva & Souza Advogados", phone: "+551133334444" });
    expect(matchOf(listed, row({ phone: "1133334444" }))).toMatchObject({ method: "phone" });
    expect(matchOf(listed, row({ legalName: "SILVA E SOUZA ADVOGADOS" }))).toMatchObject({
      method: "name",
    });
  });

  it("looks again in the other words people use for the activity", () => {
    expect(otherMapQuery({ country: "BR", cnaes: ["6911701"] }, "Serviços advocatícios")).toBe(
      "Advocacia",
    );
    expect(otherMapQuery({ country: "BR", cnaes: ["6911701"] }, "advocacia")).toBe(
      "escritorio de advocacia",
    );
    expect(otherMapQuery({ country: "BR", query: "padarias" }, "padarias")).toBeUndefined();
  });
});

describe("delivering the number asked", () => {
  const criteria = {
    country: "BR",
    cnaes: ["6911701"],
    cities: ["São Paulo - SP"],
    hasWebsite: true,
  };
  const firm = (name: string, city: string, phone: string) =>
    place({
      name,
      domain: `${phone}.adv.br`,
      phone: `+55${phone}`,
      city,
      location: { city, state: "SP" },
    });

  function widening(strictPlace?: boolean) {
    const asked: Parameters<MapSource>[0][] = [];
    const map: MapSource = async (request) => {
      asked.push(request);
      if (asked.length === 1) return [firm("Alfa Advogados", "São Paulo", "1130000001")];
      if (asked.length === 2) return [firm("Beta Advogados", "Guarulhos", "1130000002")];
      return [firm("Gama Advogados", "São Paulo", "1130000003")];
    };
    const rows = ["1130000001", "1130000002", "1130000003"].map((phone, index) =>
      row({ cnpj: `${index}1222333000181`, root: `${index}1222333`, phone }),
    );
    const prisma = {
      $queryRaw: async () => rows,
      $executeRaw: async () => 0,
      discoveryCandidate: { findMany: async () => [] },
      discoveryExclusion: { findMany: async () => [] },
      targetAccount: { findMany: async () => [] },
    };
    const provider = new MapsFirstDiscovery({ prisma: prisma as never, map });
    return { provider, asked, criteria: { ...criteria, ...(strictPlace ? { strictPlace } : {}) } };
  }

  it("widens to the neighbor cities of the metropolitan region, then the city in other words, until it has enough", async () => {
    const { provider, asked, criteria: wanted } = widening();
    const handed: string[][] = [];
    const progress: string[] = [];
    let stats: { widenedTo?: string } = {};
    const found = await provider.search(
      wanted,
      3,
      undefined,
      (seen) => {
        stats = seen;
      },
      {
        spaceId: "ws",
        onFound: async (companies) => {
          handed.push(companies.map((company) => company.name));
          return handed.flat().length;
        },
        onProgress: (step) => {
          progress.push(`${step.stage}:${step.place.split(",")[0]}`);
        },
      },
    );
    expect(asked).toHaveLength(3);
    expect(asked[1]?.places.map((city) => city.name)).toContain("Guarulhos");
    expect(asked[2]).toMatchObject({ query: "Advocacia", places: [{ name: "São Paulo" }] });
    expect(handed).toEqual([["Alfa Advogados"], ["Beta Advogados"], ["Gama Advogados"]]);
    expect(found).toHaveLength(3);
    expect(stats.widenedTo).toBe("Grande São Paulo");
    expect(progress.slice(0, 3)).toEqual(["map:São Paulo", "registry:São Paulo", "map:Guarulhos"]);
  });

  it("stops as soon as it has the number asked", async () => {
    const { provider, asked, criteria: wanted } = widening();
    await provider.search(wanted, 1, undefined, undefined, {
      spaceId: "ws",
      onFound: async (companies) => companies.length,
    });
    expect(asked).toHaveLength(1);
  });

  it("keeps to the cities named when the search says so", async () => {
    const { provider, asked, criteria: wanted } = widening(true);
    await provider.search(wanted, 3, undefined, undefined, { spaceId: "ws" });
    expect(asked.map((request) => request.places.map((city) => city.name))).toEqual([
      ["São Paulo"],
      ["São Paulo"],
    ]);
  });

  it("does not look again when the first look did not pay for its places", async () => {
    const asked: Parameters<MapSource>[0][] = [];
    // Twenty businesses on the map, and only one the registry confirms with the filters asked: the map spent on nineteen
    // places nobody pays for, so neither the neighbor cities nor other words are tried.
    const map: MapSource = async (request) => {
      asked.push(request);
      return Array.from({ length: 20 }, (_, index) =>
        firm(`Firma ${index}`, "São Paulo", `11300000${String(index).padStart(2, "0")}`),
      );
    };
    const prisma = {
      $queryRaw: async () => [
        row({ cnpj: "01222333000181", root: "01222333", phone: "1130000000" }),
      ],
      $executeRaw: async () => 0,
      discoveryCandidate: { findMany: async () => [] },
      discoveryExclusion: { findMany: async () => [] },
      targetAccount: { findMany: async () => [] },
    };
    const provider = new MapsFirstDiscovery({ prisma: prisma as never, map });
    const found = await provider.search(criteria, 5, undefined, undefined, { spaceId: "ws" });
    expect(found).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });

  it("gives what it has when the time is up", async () => {
    const { provider, asked, criteria: wanted } = widening();
    await provider.search(wanted, 3, undefined, undefined, { spaceId: "ws", deadlineMs: 10_000 });
    expect(asked).toHaveLength(1);
  });
});

describe("what a map search lists and costs", () => {
  const plain = { country: "BR", cities: ["São Paulo - SP"], query: "padarias", hasWebsite: true };

  it("lists about two places for each company asked, four when size, MEI or Simples is asked too", async () => {
    const plainRun = discovery([], []);
    await plainRun.provider.search(plain, 20, undefined, undefined, { spaceId: "ws", target: 10 });
    expect(plainRun.asked[0]?.limit).toBe(20);
    const filtered = discovery([], []);
    await filtered.provider.search({ ...plain, mei: true }, 20, undefined, undefined, {
      spaceId: "ws",
      target: 10,
    });
    expect(filtered.asked[0]?.limit).toBe(40);
  });

  it("sizes the list by the number asked, not by what the caller can take", async () => {
    const run = discovery([], []);
    await run.provider.search(plain, 100, undefined, undefined, { spaceId: "ws", target: 5 });
    expect(run.asked[0]?.limit).toBe(10);
  });

  it("reports what each map run cost, from the places it listed", async () => {
    const costs: number[] = [];
    const run = discovery(
      [
        place({ name: "Padaria Pão Bom", domain: "paobom.com.br" }),
        place({ name: "Padaria Dois", domain: "dois.com.br" }),
      ],
      [],
    );
    await run.provider.search(plain, 10, undefined, undefined, {
      spaceId: "ws",
      target: 5,
      onProviderCost: (provider, micros) => {
        expect(provider).toBe("apify");
        costs.push(micros);
      },
    });
    expect(costs[0]).toBe(200 + 2 * 4_000);
  });

  it("refuses generic single-word false collisions unless trade/legal core equals or leads with a distinctive brand word", () => {
    expect(
      matchScore(
        place({ name: "Cortex" }),
        row({ tradeName: null, legalName: "PAPELARIA CORTEX BRASIL LTDA" }),
      ),
    ).toBe(0);
    expect(
      matchScore(
        place({ name: "Tecnologia" }),
        row({ tradeName: null, legalName: "TECNOLOGIA AVANCADA LTDA" }),
      ),
    ).toBe(0);
    expect(
      matchScore(
        place({ name: "Translog" }),
        row({ tradeName: "TRANSLOG", legalName: "TRANSLOG TRANSPORTES LTDA" }),
      ),
    ).toBeGreaterThanOrEqual(1);
    expect(
      matchScore(
        place({ name: "Contabilizei" }),
        row({ tradeName: null, legalName: "CONTABILIZEI CONTABILIDADE LTDA" }),
      ),
    ).toBeGreaterThanOrEqual(1);
  });

  it("confirms web companies by their extracted CNPJ directly in the local Receita DB even with no CNAE or phone", async () => {
    const queries: string[] = [];
    const targetRow = row({
      cnpj: "44555666000199",
      root: "44555666",
      tradeName: "IMPORTA FACIL",
      legalName: "IMPORTA FACIL COMERCIO EXTERIOR LTDA",
      phone: "1130001111",
    });
    const web: MapSource = async () => [
      {
        name: "Importa Fácil",
        domain: "importafacil.com.br",
        cnpj: "44.555.666/0001-99",
        city: "São Paulo",
        state: "SP",
        country: "BR",
        location: { city: "São Paulo", state: "SP" },
      },
    ];
    const prisma = {
      $queryRaw: async (strings: ReadonlyArray<string>) => {
        const sql = strings.join("?");
        queries.push(sql);
        // Trigram index check returns not ready (0), exact CNPJ lookup returns targetRow
        if (sql.includes("pg_class")) return [{ ready: 0 }];
        if (sql.includes('e."cnpj" = ANY')) return [targetRow];
        return [];
      },
      $executeRaw: async () => 0,
      discoveryCandidate: { findMany: async () => [] },
      discoveryExclusion: { findMany: async () => [] },
      targetAccount: { findMany: async () => [] },
    };
    const provider = new MapsFirstDiscovery({
      prisma: prisma as never,
      map: async () => [],
      web,
    });
    const found = await provider.search(
      { country: "BR", query: "importadoras", state: "SP", cities: ["São Paulo"] },
      5,
      undefined,
      undefined,
      { spaceId: "ws", target: 5 },
    );
    expect(queries.some((sql) => sql.includes('e."cnpj" = ANY'))).toBe(true);
    expect(found).toHaveLength(1);
    expect(found[0]?.cnpj).toBe("44555666000199");
    expect(found[0]?.domain).toBe("importafacil.com.br");
  });
});
