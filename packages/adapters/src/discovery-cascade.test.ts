import type { CompanyRegistry } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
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
});

describe("the size of a company", () => {
  it("reads MEI, micro, small and the rest", () => {
    expect(sizeOf(registry({ mei: true }))).toBe("mei");
    expect(sizeOf(registry({ size: "MICRO EMPRESA" }))).toBe("me");
    expect(sizeOf(registry({ size: "EMPRESA DE PEQUENO PORTE" }))).toBe("epp");
    expect(sizeOf(registry({ size: "DEMAIS" }))).toBe("demais");
    expect(sizeOf(registry({ size: undefined }))).toBeUndefined();
  });
});

describe("the second step of a search", () => {
  const deps = (found: string | null, record: CompanyRegistry | null) => ({
    cnpj: { find: vi.fn(async () => found) },
    registry: { lookup: vi.fn(async () => record) },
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
      },
    });
  });

  it("takes nothing from a registry record of another company", async () => {
    const out = await enrichFromRegistry(
      alfa,
      deps(VALID, registry({ legalName: "BETA LTDA", tradeName: "" })),
    );
    expect(out).toEqual(alfa);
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
