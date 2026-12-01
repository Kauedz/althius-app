import { describe, expect, it } from "vitest";
import { getCnaeHierarchy } from "./cnae-hierarchy";
import {
  buildCompanyBaseFilter,
  countActiveFilters,
  DEFAULT_DESCOBERTA_FILTERS,
  DescobertaFilterError,
  decodeDescobertaUrlFilters,
  EMPTY_DESCOBERTA_FILTERS,
  isBasicFiltersActive,
  sizesForRevenueBounds,
  toCompanyBaseFilter,
  uiFiltersFromCompanyBaseFilter,
  withBasicFilters,
} from "./filters-model";
import {
  formatCepDisplay,
  formatCnpjDisplay,
  formatCompactCount,
  parseBulkIdentifiers,
  parseCompactNumber,
} from "./format";

describe("Descoberta formatting & parsers", () => {
  it("parses compact Brazilian and Driva shorthand values (500K, 3,5M, R$ 250.000)", () => {
    expect(parseCompactNumber("500K")).toBe(500_000);
    expect(parseCompactNumber("500 mil")).toBe(500_000);
    expect(parseCompactNumber("3,5M")).toBe(3_500_000);
    expect(parseCompactNumber("3.5M")).toBe(3_500_000);
    expect(parseCompactNumber("R$ 4,8 mi")).toBe(4_800_000);
    expect(parseCompactNumber("1,2B")).toBe(1_200_000_000);
    expect(parseCompactNumber("R$ 250.000")).toBe(250_000);
    expect(parseCompactNumber("81000")).toBe(81_000);
    expect(parseCompactNumber("")).toBeUndefined();
    expect(parseCompactNumber("-50K")).toBeUndefined();
    expect(parseCompactNumber("abc")).toBeUndefined();
  });

  it("formats compact counts in pt-BR style ('27,3M', '500K')", () => {
    expect(formatCompactCount(27_300_000, "pt-BR")).toBe("27,3M");
    expect(formatCompactCount(28_654_370, "pt-BR")).toBe("28,7M");
    expect(formatCompactCount(500_000, "pt-BR")).toBe("500K");
    expect(formatCompactCount(842, "pt-BR")).toBe("842");
  });

  it("formats CNPJ and CEP and parses bulk identifiers", () => {
    expect(formatCnpjDisplay("12345678000195")).toBe("12.345.678/0001-95");
    expect(formatCnpjDisplay("12345678")).toBe("12.345.678");
    expect(formatCepDisplay("01310100")).toBe("01310-100");

    const bulk = parseBulkIdentifiers(
      "12.345.678/0001-95\n11222333\nAcme Logística Ltda; Transportadora Sul",
    );
    expect(bulk.cnpjs).toEqual(["12345678000195", "11222333"]);
    expect(bulk.names).toEqual(["Acme Logística Ltda", "Transportadora Sul"]);
  });
});

describe("5-level CNAE hierarchy", () => {
  it("walks all 5 levels from Seção -> Divisão -> Grupo -> Classe -> Subclasse", () => {
    const hierarchy = getCnaeHierarchy();
    expect(hierarchy.sections.length).toBeGreaterThanOrEqual(20);

    const secJ = hierarchy.nodeById("S:J");
    expect(secJ?.level).toBe(1);

    const divs = hierarchy.childrenOf("S:J");
    expect(divs.some((d) => d.id === "62" && d.level === 2)).toBe(true);

    const groups = hierarchy.childrenOf("62");
    expect(groups.some((g) => g.id === "620" && g.level === 3)).toBe(true);

    const classes = hierarchy.childrenOf("620");
    expect(classes.some((c) => c.id === "6201" && c.level === 4)).toBe(true);

    const subclasses = hierarchy.childrenOf("6201");
    expect(subclasses.some((s) => s.id === "6201501" && s.level === 5)).toBe(true);

    expect(hierarchy.expandToPrefixes(["S:J"])).toEqual(["58", "59", "60", "61", "62", "63"]);
    expect(hierarchy.expandToPrefixes(["6201501"])).toEqual(["6201501"]);
  });
});

describe("Descoberta filter state & CompanyBaseFilter mapper", () => {
  it("enables Filtros básicos (Ativa, Privada, Matriz) by default and toggles cleanly", () => {
    expect(isBasicFiltersActive(DEFAULT_DESCOBERTA_FILTERS)).toBe(true);
    expect(countActiveFilters(DEFAULT_DESCOBERTA_FILTERS)).toBe(3);

    const mapped = toCompanyBaseFilter(DEFAULT_DESCOBERTA_FILTERS);
    expect(mapped).toEqual({
      situations: ["02"],
      legalNatureKind: "privada",
      branch: "matriz",
    });

    const cleared = withBasicFilters(DEFAULT_DESCOBERTA_FILTERS, false);
    expect(isBasicFiltersActive(cleared)).toBe(false);
    expect(countActiveFilters(cleared)).toBe(0);
    expect(toCompanyBaseFilter(cleared)).toEqual({});
  });

  it("maps revenue bounds (500K to 3,5M), macro-regions, primary/secondary CNAE, debts, and Simples annex", () => {
    expect(sizesForRevenueBounds(500_000, 3_500_000, 2026)).toEqual(["epp"]);
    expect(sizesForRevenueBounds(100_000, 1_000_000, 2026)).toEqual(["me", "epp"]);

    const filter = toCompanyBaseFilter({
      ...EMPTY_DESCOBERTA_FILTERS,
      base: "ineditas",
      primaryCnaes: ["6201"],
      regions: ["Sul"],
      revenueMinInput: "500K",
      revenueMaxInput: "3,5M",
      employeesMinInput: "10",
      employeesMaxInput: "80",
      hasDebt: "yes",
      debtKind: "fgts",
      debtMinInput: "50K",
      simplesAnnex: [3, 5],
      radiusFromCnpj: "12.345.678/0001-95",
      radiusKmInput: "25",
    });

    expect(filter).toMatchObject({
      excludeKnown: true,
      cnaes: ["6201"],
      cnaeScope: "primary",
      states: ["PR", "RS", "SC"],
      sizes: ["epp"],
      employeesMin: 10,
      employeesMax: 80,
      hasDebt: true,
      debtKind: "fgts",
      debtMin: 50_000,
      simplesAnnex: [3, 5],
      radiusFromCnpj: "12345678000195",
      radiusKm: 25,
    });
  });

  it("sends OU ('any') social channels and the domain to the server, never X", () => {
    expect(
      toCompanyBaseFilter({
        ...EMPTY_DESCOBERTA_FILTERS,
        socialChannels: ["instagram", "linkedin", "x"],
        socialMatchMode: "any",
        domainQuery: "https://www.Acme.com.br/contato",
      }),
    ).toEqual({ socialAny: ["instagram", "linkedin"], domain: "acme.com.br" });
    expect(
      toCompanyBaseFilter({
        ...EMPTY_DESCOBERTA_FILTERS,
        socialChannels: ["instagram", "website"],
        socialMatchMode: "all",
      }),
    ).toEqual({ hasWebsite: true, hasInstagram: true });
  });

  it("reports an invalid filter instead of searching the whole base", () => {
    const result = buildCompanyBaseFilter({
      ...EMPTY_DESCOBERTA_FILTERS,
      cities: ["x".repeat(150)],
    });
    expect(result).toEqual({ ok: false, fields: ["cities"] });
    expect(() =>
      toCompanyBaseFilter({ ...EMPTY_DESCOBERTA_FILTERS, cities: ["x".repeat(150)] }),
    ).toThrow(DescobertaFilterError);
  });
});

describe("site audience and technology filters", () => {
  it("send the bands and technologies chosen, and nothing when none is", () => {
    expect(
      toCompanyBaseFilter({
        ...EMPTY_DESCOBERTA_FILTERS,
        trafficBands: ["top10k", "unranked"],
        techs: ["shopify", "metaPixel"],
      }),
    ).toMatchObject({ trafficBand: ["top10k", "unranked"], techs: ["shopify", "metaPixel"] });
    const none = toCompanyBaseFilter(EMPTY_DESCOBERTA_FILTERS);
    expect(none).not.toHaveProperty("trafficBand");
    expect(none).not.toHaveProperty("techs");
  });

  it("count as one active filter, whichever of the two is used", () => {
    const base = countActiveFilters(EMPTY_DESCOBERTA_FILTERS);
    expect(countActiveFilters({ ...EMPTY_DESCOBERTA_FILTERS, techs: ["wix"] })).toBe(base + 1);
    expect(
      countActiveFilters({
        ...EMPTY_DESCOBERTA_FILTERS,
        trafficBands: ["top1m"],
        techs: ["wix", "ga"],
      }),
    ).toBe(base + 1);
  });
});

describe("URL filter hydration (decodeDescobertaUrlFilters & uiFiltersFromCompanyBaseFilter)", () => {
  it("hydrates base64url filters generated by open_app_view into UI filter state", () => {
    const payload = {
      states: ["SP"],
      cities: ["São Paulo"],
      cnaes: ["6201501"],
      sizes: ["demais"],
      employeesMin: 50,
      hasWebsite: true,
      hasLinkedin: true,
      excludeKnown: true,
    };
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const decoded = decodeDescobertaUrlFilters(encoded);
    expect(decoded).toMatchObject(payload);

    const ui = uiFiltersFromCompanyBaseFilter(decoded!);
    expect(ui.states).toEqual(["SP"]);
    expect(ui.cities).toEqual(["São Paulo"]);
    expect(ui.primaryCnaes).toEqual(["6201501"]);
    expect(ui.sizes).toEqual(["demais"]);
    expect(ui.employeesMinInput).toBe("50");
    expect(ui.base).toBe("ineditas");
    expect(ui.socialChannels).toEqual(["website", "linkedin"]);
    expect(ui.socialMatchMode).toBe("must_contain");
    expect(toCompanyBaseFilter(ui)).toMatchObject(payload);
  });

  it("ignores malformed or invalid URL filter payloads safely", () => {
    expect(decodeDescobertaUrlFilters(null)).toBeUndefined();
    expect(decodeDescobertaUrlFilters("%%%invalid%%%")).toBeUndefined();
    expect(decodeDescobertaUrlFilters("e30")).toEqual({});
  });
});
