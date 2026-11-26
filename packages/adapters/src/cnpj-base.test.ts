import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  cityOfRow,
  companyOfBase,
  companyOfRow,
  csvFields,
  establishmentOfRow,
  RegistryBaseDiscovery,
  simplesOfRow,
} from "./cnpj-base.js";

/** An invented establishment in the layout the Federal Revenue publishes, field by field. */
const ESTABLISHMENT = [
  "11222333",
  "0001",
  "81",
  "1",
  "ARROZEIRA ALFA",
  "02",
  "20150302",
  "00",
  "",
  "",
  "20150302",
  "0111301",
  "4623199,0111302",
  "RUA",
  "BARAO DE JAGUARA",
  "1481",
  "SALA 2",
  "CENTRO",
  "96010000",
  "RS",
  "8791",
  "53",
  "32223333",
  "",
  "",
  "",
  "",
  "CONTATO@ALFA.EXAMPLE",
  "",
  "",
];

const line = (fields: string[]) => fields.map((field) => `"${field}"`).join(";");

describe("reading the Federal Revenue's files", () => {
  it("splits a line on semicolons outside quotes, and unquotes each field", () => {
    expect(csvFields('"A";"B; C";"";"D ""E"""')).toEqual(["A", "B; C", "", 'D "E"']);
  });

  it("reads an active establishment, with its CNAEs, address, phone, and corporate email domain (never local-part)", () => {
    const parsed = establishmentOfRow(csvFields(line(ESTABLISHMENT)));
    expect(parsed).toMatchObject({
      cnpj: "11222333000181",
      root: "11222333",
      headOffice: true,
      tradeName: "ARROZEIRA ALFA",
      openedAt: "2015-03-02",
      mainCnae: "0111301",
      secondaryCnaes: ["4623199", "0111302"],
      state: "RS",
      cityCode: "8791",
      street: "RUA BARAO DE JAGUARA",
      number: "1481",
      complement: "SALA 2",
      district: "CENTRO",
      districtKey: "centro",
      postalCode: "96010000",
      phone: "5332223333",
      emailDomain: "alfa.example",
    });
    expect(JSON.stringify(parsed)).not.toContain("contato@");

    const webmailRow = [...ESTABLISHMENT];
    webmailRow[27] = "socio@gmail.com";
    expect(establishmentOfRow(csvFields(line(webmailRow)))?.emailDomain).toBeNull();
  });

  it("leaves out an establishment that is not active, or not in the states asked for", () => {
    const closed = [...ESTABLISHMENT];
    closed[5] = "08";
    expect(establishmentOfRow(closed)).toBeNull();
    expect(establishmentOfRow(ESTABLISHMENT, new Set(["SP"]))).toBeNull();
    expect(establishmentOfRow(ESTABLISHMENT, new Set(["RS"]))).not.toBeNull();
  });

  it("reads a company with its size and capital, and Simples and MEI", () => {
    expect(
      companyOfRow(csvFields('"11222333";"ARROZEIRA ALFA LTDA";"2062";"49";"150000,50";"01";""')),
    ).toEqual({
      root: "11222333",
      legalName: "ARROZEIRA ALFA LTDA",
      size: "01",
      capital: 150000.5,
    });
    expect(companyOfRow(csvFields('"11222333";"X";"";"";"0,00";"00";""'))?.size).toBeNull();
    expect(simplesOfRow(csvFields('"11222333";"S";"20150302";"00000000";"N";"";""'))).toEqual({
      root: "11222333",
      simples: true,
      mei: false,
    });
    expect(cityOfRow(csvFields('"8791";"PELOTAS"'))).toEqual({
      code: "8791",
      name: "PELOTAS",
      nameKey: "pelotas",
    });
  });
});

const baseRow = {
  cnpj: "11222333000181",
  root: "11222333",
  headOffice: true,
  tradeName: "ARROZEIRA ALFA",
  openedAt: "2015-03-02",
  mainCnae: "0111301",
  secondaryCnaes: ["0111302"],
  state: "RS",
  cityCode: "8791",
  street: "RUA BARAO DE JAGUARA",
  number: "1481",
  complement: null,
  district: "CENTRO",
  districtKey: "centro",
  postalCode: "96010000",
  phone: "5332223333",
  cityName: "PELOTAS",
  legalName: "ARROZEIRA ALFA LTDA",
  size: "01",
  capital: 150000,
  simples: true,
  mei: false,
};

describe("a company of the base", () => {
  it("is the registry's company with every fact a filter asks for, its activity named from the CNAE list", () => {
    expect(companyOfBase(baseRow)).toEqual({
      name: "Arrozeira Alfa",
      legalName: "ARROZEIRA ALFA LTDA",
      tradeName: "ARROZEIRA ALFA",
      cnpj: "11222333000181",
      industry: "Cultivo de arroz",
      city: "Pelotas",
      state: "RS",
      country: "BR",
      taxRegime: "simples",
      location: {
        street: "Rua Barao De Jaguara",
        number: "1481",
        district: "Centro",
        city: "Pelotas",
        state: "RS",
        postalCode: "96010000",
      },
      profile: {
        phone: "5332223333",
        cnae: { code: "0111301", description: "Cultivo de arroz" },
        secondaryCnaes: [{ code: "0111302", description: "Cultivo de milho" }],
        size: "me",
        simples: true,
        mei: false,
        capital: 150000,
        openedAt: "2015-03-02",
        branch: "matriz",
        registryStatus: "ATIVA",
        match: { method: "registry", confidence: 90, tier: "high" },
      },
    });
  });

  it("is an MEI when the registry flags it so, whatever its size code", () => {
    expect(companyOfBase({ ...baseRow, mei: true }).profile?.size).toBe("mei");
  });

  it("uses the legal name when the trade name is a placeholder", () => {
    expect(companyOfBase({ ...baseRow, tradeName: "***" }).name).toBe("Arrozeira Alfa Ltda");
    expect(companyOfBase({ ...baseRow, tradeName: baseRow.cnpj }).name).toBe("Arrozeira Alfa Ltda");
  });

  it("falls back to a labelled CNPJ only when the base has no real name", () => {
    expect(companyOfBase({ ...baseRow, tradeName: null, legalName: null }).name).toBe(
      "CNPJ 11222333000181",
    );
  });
});

describe("searching the base", () => {
  const criteria = (over: Record<string, unknown>) =>
    DiscoveryCriteriaSchema.parse({ cnaes: ["0111301"], ...over });

  function base(rows: unknown[] = [baseRow], states: string[][] = [["RS"]]) {
    const queryRaw = vi.fn(async (strings: TemplateStringsArray | { strings?: string[] }) => {
      const text = Array.isArray(strings) ? strings.join("?") : JSON.stringify(strings);
      return text.includes("cnpj_base_imports") ? states.map((item) => ({ states: item })) : rows;
    });
    const prisma = {
      $queryRaw: queryRaw,
      $executeRaw: vi.fn(),
      discoveryCandidate: { findMany: vi.fn(async () => [{ cnpjRoot: "99888777" }]) },
      discoveryExclusion: { findMany: vi.fn(async () => []) },
      targetAccount: { findMany: vi.fn(async () => [{ legalIdentifier: "55444333000100" }]) },
    };
    return { provider: new RegistryBaseDiscovery({ prisma: prisma as never }), prisma, queryRaw };
  }

  it("covers a search for CNAEs in a state it holds, or anywhere once it holds all of Brazil", async () => {
    expect(await base().provider.covers(criteria({ state: "RS" }))).toBe(true);
    expect(await base().provider.covers(criteria({ state: "SP" }))).toBe(false);
    expect(await base().provider.covers(criteria({}))).toBe(false);
    expect(await base([], [[]]).provider.covers(criteria({ state: "SP" }))).toBe(true);
    expect(
      await base().provider.covers(DiscoveryCriteriaSchema.parse({ query: "x", state: "RS" })),
    ).toBe(false);
  });

  it("covers a signal of the registry wherever it holds the state, with no CNAE needed", async () => {
    const signal = (id: string, state = "RS") =>
      DiscoveryCriteriaSchema.parse({ signal: id, state });
    expect(await base().provider.covers(signal("nova-empresa-aberta"))).toBe(true);
    expect(await base().provider.covers(signal("nova-empresa-aberta", "SP"))).toBe(false);
    expect(await base().provider.covers(signal("abertura-de-vagas"))).toBe(false);
  });

  it("looks for a registry signal by its recipe, and says on each company why it came", async () => {
    const { prisma, queryRaw } = base([{ ...baseRow, headOffice: false }]);
    const provider = new RegistryBaseDiscovery({
      prisma: prisma as never,
      now: () => new Date("2026-11-07T12:00:00.000Z"),
    });
    const [company] = await provider.search(
      DiscoveryCriteriaSchema.parse({ signal: "nova-filial-ou-sede", state: "RS" }),
      5,
    );
    // Opened in the last 180 days, branches only.
    const query = JSON.stringify(queryRaw.mock.calls.at(-1));
    expect(query).toContain("2026-05-11");
    expect(query).toContain('headOffice\\" = ');
    expect(company?.evidence).toEqual({
      typeId: "nova-filial-ou-sede",
      phrase: "Filial aberta em 02/03/2015 em Pelotas - RS",
      source: "Receita Federal",
      publishedAt: "2015-03-02T00:00:00.000Z",
    });
  });

  it("finds the registry's companies, past the ones the workspace already has, and says how many", async () => {
    const { provider, prisma } = base();
    const onStats = vi.fn();
    const found = await provider.search(criteria({ state: "RS" }), 5, undefined, onStats, {
      spaceId: "ws",
    });
    expect(found.map((company) => company.name)).toEqual(["Arrozeira Alfa"]);
    expect(onStats).toHaveBeenCalledWith({ returned: 1, named: 1, inPlace: 1 });
    expect(prisma.discoveryCandidate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ spaceId: "ws" }) }),
    );
  });

  it("expands segment into CNAEs, excludes MEIs by default on nova-empresa-aberta, and passes capitalMin", async () => {
    const { provider, queryRaw } = base();
    expect(
      await provider.covers(DiscoveryCriteriaSchema.parse({ segment: "legal", state: "RS" })),
    ).toBe(true);
    await provider.search(
      DiscoveryCriteriaSchema.parse({
        signal: "nova-empresa-aberta",
        segment: "legal",
        state: "RS",
        capitalMin: 50_000,
      }),
      5,
    );
    const sqlText = JSON.stringify(queryRaw.mock.calls.at(-1));
    expect(sqlText).toContain("6911701");
    expect(sqlText).toContain("IS NOT TRUE");
    expect(sqlText).toContain("capital");
  });
});
