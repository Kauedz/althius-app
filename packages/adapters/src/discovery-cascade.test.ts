import type { CompanyRegistry } from "@althius/contracts";
import { estimatedAnnualRevenueForSize } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  candidateOfRegistry,
  cnpjsIn,
  enrichAll,
  enrichFromRegistry,
  sameCompany,
  sizeOf,
  WebSearchCnpjFinder,
} from "./discovery-cascade.js";
import type { FoundCompany } from "./discovery-provider.js";

const credentials = async () => ({ baseUrl: "https://data.example/", token: "tok" });
const VALID = "11222333000181";

const registry = (over: Partial<CompanyRegistry> = {}): CompanyRegistry => ({
  legalName: "CONSTRUTORA ALFA LTDA",
  tradeName: "ALFA OBRAS",
  status: "ATIVA",
  city: "CAMPINAS",
  state: "SP",
  mainActivity: "Construção de edifícios",
  cnaeCode: "4120400",
  size: "MICRO EMPRESA",
  simples: true,
  mei: false,
  capital: 50000,
  openedAt: "2015-03-02",
  partners: 2,
  branch: "matriz",
  secondaryCnaes: [{ code: "4930202", description: "Transporte rodoviário de carga" }],
  district: "CENTRO",
  street: "R BARAO DE JAGUARA",
  postalCode: "13015002",
  ...over,
});

const alfa: FoundCompany = {
  name: "Construtora Alfa",
  domain: "alfa.example",
  location: { city: "Campinas", state: "SP" },
  profile: { phone: "(19) 3333-4444", rating: 4.6 },
};

describe("finding a CNPJ in text", () => {
  it("keeps only CNPJs with valid check digits, with or without punctuation, without repeats", () => {
    expect(
      cnpjsIn(`CNPJ 11.222.333/0001-81 · outro 11222333000181 · falso 11.222.333/0001-82`),
    ).toEqual([VALID]);
  });

  it("asks the web for the name, city and the word CNPJ, with a spending ceiling", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ output: { results: [{ snippet: "CNPJ: 11.222.333/0001-81" }] } }),
        ),
    ) as unknown as typeof fetch;
    const found = await new WebSearchCnpjFinder({ credentials, fetcher }).find({
      name: "Construtora Alfa",
      city: "Campinas",
      state: "SP",
    });
    expect(found).toBe(VALID);
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe("https://data.example/call/treg.web.search");
    expect(JSON.parse(String(init.body))).toEqual({ q: '"Construtora Alfa" Campinas SP CNPJ' });
    expect(init.headers).toMatchObject({ "X-Treg-Route-Max-Cost": "0.005" });
  });

  it("reads cost from X-Treg-Cost-Micro header and reports it to onCost", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ output: { results: [{ snippet: `CNPJ: ${VALID}` }] } }), {
          headers: { "X-Treg-Cost-Micro": "1500" },
        }),
    ) as unknown as typeof fetch;
    const onCost = vi.fn();
    const found = await new WebSearchCnpjFinder({ credentials, fetcher }).find(
      { name: "Construtora Alfa", city: "Campinas", state: "SP" },
      onCost,
    );
    expect(found).toBe(VALID);
    expect(onCost).toHaveBeenCalledWith(1500);
  });
});

describe("the same company", () => {
  it("shares a distinctive word of the name and the city", () => {
    expect(sameCompany(alfa, registry())).toBe(true);
  });

  it("is not a company with none of the name's words, or in another city", () => {
    expect(sameCompany(alfa, registry({ legalName: "BETA LTDA", tradeName: "BETA" }))).toBe(false);
    expect(sameCompany(alfa, registry({ city: "SOROCABA" }))).toBe(false);
  });

  it("ignores words every company has, such as LTDA or comércio", () => {
    expect(
      sameCompany(
        { name: "Comércio Ltda" },
        registry({ legalName: "OUTRO COMERCIO LTDA", tradeName: "" }),
      ),
    ).toBe(false);
  });

  it("accepts a job vacancy whose city diverges from the registered head office (CNPJ sede em SP e vaga no RJ)", () => {
    // Decisão documentada: empresas contratam em outras regiões além de sua sede.
    // Quando a evidência vem de vagas, a vaga no RJ e a sede do CNPJ em SP pertencem à mesma empresa.
    const vaga = {
      name: "Construtora Alfa",
      city: "Rio de Janeiro",
      state: "RJ",
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Engenheiro Civil",
        source: "vagas",
      },
    };
    expect(sameCompany(vaga, registry({ city: "SAO PAULO", state: "SP" }))).toBe(true);
  });

  it("matches compound names and acronyms like GRUPOVR and GRUPO VR", () => {
    expect(
      sameCompany(
        { name: "GRUPOVR", city: "São Paulo", state: "SP" },
        registry({ tradeName: "GRUPO VR", legalName: "VR BENEFICIOS S.A.", city: "SAO PAULO" }),
      ),
    ).toBe(true);
    expect(
      sameCompany(
        { name: "GRUPO VR", city: "São Paulo", state: "SP" },
        registry({ tradeName: "VR", legalName: "VR BENEFICIOS S.A.", city: "SAO PAULO" }),
      ),
    ).toBe(true);
  });
});

describe("the size of a company", () => {
  it("reads MEI, micro, small and the rest", () => {
    expect(sizeOf(registry({ mei: true }))).toBe("mei");
    expect(sizeOf(registry({ size: "MICRO EMPRESA" }))).toBe("me");
    expect(sizeOf(registry({ size: "EMPRESA DE PEQUENO PORTE" }))).toBe("epp");
    expect(sizeOf(registry({ size: "DEMAIS" }))).toBe("demais");
    expect(sizeOf(registry({ size: "GRANDE PORTE" }))).toBe("demais");
    expect(sizeOf(registry({ size: undefined }))).toBeUndefined();
  });
});

describe("a company read straight from its CNPJ", () => {
  it("is the registry's company: its name, activity, address and every fact the filters use", () => {
    expect(candidateOfRegistry(VALID, registry({ phone: "1933334444", number: "1481" }))).toEqual({
      name: "Alfa Obras",
      cnpj: VALID,
      segment: "Construção de edifícios",
      taxRegime: "simples",
      location: {
        street: "R Barao De Jaguara",
        number: "1481",
        district: "Centro",
        city: "Campinas",
        state: "SP",
        postalCode: "13015002",
      },
      profile: {
        phone: "1933334444",
        cnae: { code: "4120400", description: "Construção de edifícios" },
        size: "me",
        estimatedAnnualRevenue: estimatedAnnualRevenueForSize("me"),
        simples: true,
        mei: false,
        capital: 50000,
        openedAt: "2015-03-02",
        partners: 2,
        branch: "matriz",
        secondaryCnaes: [{ code: "4930202", description: "Transporte rodoviário de carga" }],
        registryStatus: "ATIVA",
        match: { method: "registry", confidence: 90, tier: "high" },
      },
    });
  });

  it("is named by its legal name when it has no trade name", () => {
    expect(candidateOfRegistry(VALID, registry({ tradeName: undefined })).name).toBe(
      "Construtora Alfa Ltda",
    );
  });
});

describe("the second step of a search", () => {
  const deps = (found: string | null, record: CompanyRegistry | null) => ({
    cnpj: { find: vi.fn(async () => found) },
    registry: { lookup: vi.fn(async () => record) },
  });

  it("asks nothing more of a company the registry already confirmed, as the base gives it", async () => {
    const confirmed = {
      ...alfa,
      cnpj: VALID,
      profile: { ...alfa.profile, registryStatus: "ATIVA" },
    };
    const sources = deps(VALID, registry());
    expect(await enrichFromRegistry(confirmed, sources)).toEqual(confirmed);
    expect(sources.cnpj.find).not.toHaveBeenCalled();
    expect(sources.registry.lookup).not.toHaveBeenCalled();
  });

  it("puts a company with no point on the map at its CEP's, and leaves one the map placed", async () => {
    const postalCodes = {
      lookup: vi.fn(async () => ({
        city: "Campinas",
        state: "SP",
        latitude: -22.9,
        longitude: -47.06,
      })),
    };
    const placed = await enrichFromRegistry(alfa, { ...deps(VALID, registry()), postalCodes });
    // The street number goes along, so the point can be the building's and not only the street's.
    expect(postalCodes.lookup).toHaveBeenCalledWith("13015002", expect.any(Object));
    expect(placed.location).toMatchObject({ latitude: -22.9, longitude: -47.06 });
    const onMap = { ...alfa, location: { ...alfa.location, latitude: -1, longitude: -2 } };
    postalCodes.lookup.mockClear();
    expect(
      (await enrichFromRegistry(onMap, { ...deps(VALID, registry()), postalCodes })).location,
    ).toMatchObject({
      latitude: -1,
      longitude: -2,
    });
    expect(postalCodes.lookup).not.toHaveBeenCalled();
  });

  it("adds the CNPJ and the registry's facts, and keeps what the map said", async () => {
    const out = await enrichFromRegistry(alfa, deps(VALID, registry()));
    expect(out).toMatchObject({
      cnpj: VALID,
      taxRegime: "simples",
      profile: {
        phone: "(19) 3333-4444",
        rating: 4.6,
        cnae: { code: "4120400", description: "Construção de edifícios" },
        size: "me",
        simples: true,
        capital: 50000,
        openedAt: "2015-03-02",
        partners: 2,
        registryStatus: "ATIVA",
        branch: "matriz",
        secondaryCnaes: [{ code: "4930202", description: "Transporte rodoviário de carga" }],
      },
    });
  });

  it("fills in the parts of the address the map did not give from the registry, and keeps the map's own", async () => {
    const out = await enrichFromRegistry(alfa, deps(VALID, registry()));
    expect(out.location).toMatchObject({
      city: "Campinas",
      state: "SP",
      district: "Centro",
      street: "R Barao De Jaguara",
      postalCode: "13015002",
    });
  });

  it("fills in the domain from registry corporate email when company has none", async () => {
    const withoutDomain = { ...alfa, domain: undefined };
    const out = await enrichFromRegistry(
      withoutDomain,
      deps(VALID, registry({ email: "contato@alfaobras.com.br" })),
    );
    expect(out.domain).toBe("alfaobras.com.br");
  });

  it("takes nothing from a registry record of another company", async () => {
    const out = await enrichFromRegistry(
      alfa,
      deps(VALID, registry({ legalName: "BETA LTDA", tradeName: "" })),
    );
    expect(out).toEqual(alfa);
  });

  it("drops a page CNPJ that belongs to another company and looks up the name instead", async () => {
    const footer = "03753088000100";
    const sources = {
      cnpj: { find: vi.fn(async () => VALID) },
      registry: {
        lookup: vi.fn(async (cnpj: string) =>
          cnpj === VALID
            ? registry()
            : registry({ legalName: "CATHO ONLINE LTDA", tradeName: "CATHO" }),
        ),
      },
    };
    const out = await enrichFromRegistry({ ...alfa, cnpj: footer }, sources);
    expect(out.cnpj).toBe(VALID);
    expect(out.profile?.registryStatus).toBe("ATIVA");
    expect(sources.cnpj.find).toHaveBeenCalled();
  });

  it("leaves the company as the map gave it when no CNPJ is found or a step fails", async () => {
    expect(await enrichFromRegistry(alfa, deps(null, registry()))).toEqual(alfa);
    const failing = {
      cnpj: { find: vi.fn(async () => VALID) },
      registry: { lookup: vi.fn(async () => Promise.reject(new Error("down"))) },
    };
    expect(await enrichFromRegistry(alfa, failing)).toEqual(alfa);
  });

  it("enriches many companies, a few at a time, keeping their order", async () => {
    const companies = Array.from({ length: 7 }, (_, index) => ({
      ...alfa,
      name: `Construtora Alfa ${index}`,
    }));
    let running = 0;
    let peak = 0;
    const slow = {
      cnpj: {
        find: vi.fn(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((resolve) => setTimeout(resolve, 5));
          running -= 1;
          return null;
        }),
      },
      registry: { lookup: vi.fn() },
    };
    const out = await enrichAll(companies, slow, 3);
    expect(out.map((company) => company.name)).toEqual(companies.map((company) => company.name));
    expect(peak).toBeLessThanOrEqual(3);
  });
});
