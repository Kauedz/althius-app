import { describe, expect, it } from "vitest";
import {
  BBoxSchema,
  CompanyBaseFilterSchema,
  DESCOBERTA_SIGNAL_SCAN_MAX,
  DescobertaAddTagInput,
  DescobertaRadarInput,
  DescobertaRemoveTagInput,
  DescobertaScanSignalsInput,
  DescobertaSearchInput,
  DescobertaTagListInput,
  descobertaCatalog,
  descobertaCnaeOptions,
  gridCellDegrees,
  haversineKm,
  maskReceitaPhone,
  receitaEmailPreview,
  withReceitaContactMask,
} from "./descoberta.js";
import { CreateRoundInput, ROUND_MAX_RESULTS, RoundSchema } from "./discovery-rounds.js";

describe("gridCellDegrees", () => {
  it("halves the cell at each zoom step", () => {
    expect(gridCellDegrees(2)).toBe(90);
    expect(gridCellDegrees(4)).toBe(22.5);
    expect(gridCellDegrees(8)).toBe(360 / 256);
    expect(gridCellDegrees(16)).toBe(360 / 2 ** 16);
  });

  it("clamps zoom to 2–16", () => {
    expect(gridCellDegrees(0)).toBe(gridCellDegrees(2));
    expect(gridCellDegrees(20)).toBe(gridCellDegrees(16));
  });
});

describe("haversineKm", () => {
  it("is about zero for the same point", () => {
    expect(haversineKm(-23.55, -46.63, -23.55, -46.63)).toBeLessThan(0.001);
  });

  it("is about 360 km between São Paulo and Rio", () => {
    const km = haversineKm(-23.55, -46.63, -22.9, -43.2);
    expect(km).toBeGreaterThan(340);
    expect(km).toBeLessThan(380);
  });
});

describe("CompanyBaseFilterSchema", () => {
  it("accepts an empty filter", () => {
    expect(CompanyBaseFilterSchema.parse({})).toEqual({});
  });

  it("strips punctuation from CNPJs and CEPs", () => {
    const parsed = CompanyBaseFilterSchema.parse({
      cnpjs: ["12.345.678/0001-95", "12345678"],
      postalCodes: ["01310-100"],
      cnaes: ["6920-6/01"],
    });
    expect(parsed.cnpjs).toEqual(["12345678000195", "12345678"]);
    expect(parsed.postalCodes).toEqual(["01310100"]);
    expect(parsed.cnaes).toEqual(["6920601"]);
  });

  it("rejects a search refine-style empty requirement: query is optional", () => {
    expect(() => DescobertaSearchInput.parse({ filters: {}, limit: 10 })).not.toThrow();
  });
});

describe("BBoxSchema", () => {
  it("rejects inverted boxes", () => {
    expect(() => BBoxSchema.parse({ south: 0, west: 0, north: -1, east: 1 })).toThrow();
    expect(() => BBoxSchema.parse({ south: -30, west: -40, north: -20, east: -50 })).toThrow();
  });

  it("accepts a box over São Paulo", () => {
    expect(BBoxSchema.parse({ south: -24, west: -47, north: -23, east: -46 })).toMatchObject({
      south: -24,
      west: -47,
    });
  });
});

describe("DescobertaRadarInput", () => {
  it("requires a centre and a radius", () => {
    expect(() => DescobertaRadarInput.parse({ latitude: -23.55, longitude: -46.63 })).toThrow();
    expect(
      DescobertaRadarInput.parse({ latitude: -23.55, longitude: -46.63, radiusKm: 10 }),
    ).toMatchObject({ limit: 20, radiusKm: 10 });
  });
});

describe("descobertaCatalog", () => {
  it("exposes stable group and field ids the search body accepts", () => {
    const catalog = descobertaCatalog();
    const ids = catalog.groups.flatMap((group) => group.fields.map((field) => field.id));
    expect(ids).toEqual(
      expect.arrayContaining([
        "cnaes",
        "states",
        "cities",
        "legalNatureKind",
        "employeesMin",
        "simplesAnnex",
        "hasDebt",
        "hasWebsite",
        "importer",
      ]),
    );
    const trade = catalog.groups.find((group) => group.id === "trade");
    expect(trade?.unavailable).toBe(true);
    const estimates = catalog.groups.find((group) => group.id === "estimates");
    expect(estimates?.badge).toBe("estimado");
    expect(
      catalog.groups
        .find((group) => group.id === "location")
        ?.fields.some((f) => f.id === "states"),
    ).toBe(true);
    for (const field of catalog.groups.flatMap((group) => group.fields)) {
      if (field.options) {
        expect(new Set(field.options.map((option) => option.value)).size).toBe(
          field.options.length,
        );
      }
    }
  });
});

describe("descobertaCnaeOptions", () => {
  it("returns divisions when no query is typed, and subclasses when one is", () => {
    expect(descobertaCnaeOptions(undefined, 3).length).toBe(3);
    const legal = descobertaCnaeOptions("691", 10);
    expect(legal.some((item) => item.value.startsWith("691"))).toBe(true);
  });
});

describe("Receita contact mask", () => {
  it("masks the phone and keeps only an e-mail preview outside the accounts", () => {
    expect(maskReceitaPhone("1134567890")).toBe("(11) 3456-••••");
    expect(maskReceitaPhone("11987654321")).toBe("(11) 98765-••••");
    expect(maskReceitaPhone(null)).toBeNull();
    expect(receitaEmailPreview("Acme.com.br")).toBe("••••@acme.com.br");
    const company = { phone: "1134567890", emailDomain: "acme.com.br" } as never;
    const masked = withReceitaContactMask(company, false) as unknown as Record<string, unknown>;
    expect(masked).toMatchObject({
      phone: "(11) 3456-••••",
      emailDomain: null,
      emailPreview: "••••@acme.com.br",
      contactMasked: true,
      inAccounts: false,
    });
    expect(JSON.stringify(masked)).not.toContain("7890");
    expect(withReceitaContactMask(company, true)).toMatchObject({
      phone: "1134567890",
      emailDomain: "acme.com.br",
      contactMasked: false,
    });
  });
});

describe("DescobertaScanSignalsInput and round limits", () => {
  it("accepts up to 200 companies in a dedicated signal scan while keeping generic round creation capped at 25", () => {
    expect(DESCOBERTA_SIGNAL_SCAN_MAX).toBe(200);
    expect(ROUND_MAX_RESULTS).toBe(25);
    const parsed = DescobertaScanSignalsInput.parse({
      filters: { states: ["SP"], cnaes: ["6920-6/01"] },
      signals: ["anuncios-meta"],
      limit: 200,
    });
    expect(parsed.limit).toBe(200);
    expect(parsed.filters?.cnaes).toEqual(["6920601"]);
    expect(() =>
      DescobertaScanSignalsInput.parse({ signals: ["anuncios-meta"], limit: 201 }),
    ).toThrow();
    expect(() => DescobertaScanSignalsInput.parse({ signals: [] })).toThrow();

    expect(() =>
      CreateRoundInput.parse({
        name: "Regular round",
        criteria: { signal: "anuncios-meta", state: "SP" },
        maxResults: 26,
      }),
    ).toThrow();
    expect(
      RoundSchema.parse({
        id: "round-200",
        name: "Signals in 200 companies",
        criteria: { signal: "anuncios-meta", state: "SP" },
        frequency: "manual",
        maxResults: 200,
        enabled: true,
        nextRunAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunFound: 0,
        lastRunStats: null,
        runRequested: true,
        createdByBotId: null,
        createdAt: "2026-11-27T12:00:00.000Z",
      }).maxResults,
    ).toBe(200);
  });
});

describe("Descoberta company tag schemas", () => {
  it("normalizes CNPJs, trims tags, and rejects blank or oversized tags", () => {
    const added = DescobertaAddTagInput.parse({
      cnpjs: ["12.345.678/0001-95"],
      tag: "  Prioridade Q4  ",
    });
    expect(added).toEqual({ cnpjs: ["12345678000195"], tag: "Prioridade Q4" });

    const removed = DescobertaRemoveTagInput.parse({
      cnpj: "12.345.678/0001-95",
      tag: "  Prioridade Q4 ",
    });
    expect(removed).toEqual({ cnpj: "12345678000195", tag: "Prioridade Q4" });

    expect(DescobertaTagListInput.parse({ cnpjs: ["12.345.678/0001-95"] })).toEqual({
      cnpjs: ["12345678000195"],
    });
    expect(() => DescobertaAddTagInput.parse({ cnpjs: ["12345678000195"], tag: "   " })).toThrow();
    expect(() =>
      DescobertaAddTagInput.parse({ cnpjs: ["12345678000195"], tag: "x".repeat(61) }),
    ).toThrow();
  });
});
