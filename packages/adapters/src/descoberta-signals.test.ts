import type { DescobertaCompany } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  buildDescobertaSignalCriteria,
  matchDescobertaSignalsFromIndex,
} from "./descoberta-signals.js";
import { fitsRegistry } from "./discovery-provider.js";

function company(overrides: Partial<DescobertaCompany> = {}): DescobertaCompany {
  return {
    cnpj: "12345678000195",
    root: "12345678",
    legalName: "AURORA CONTABILIDADE DIGITAL LTDA",
    tradeName: "AURORA CONTABIL ONLINE",
    headOffice: true,
    cnae: "6920601",
    state: "PR",
    city: "CURITIBA",
    cityCode: "4106902",
    district: null,
    postalCode: "80010000",
    street: null,
    number: null,
    openedAt: "2024-01-15",
    capital: 50_000,
    size: "01",
    simples: true,
    mei: false,
    emailDomain: "aurora-contabil.example.test",
    website: null,
    latitude: null,
    longitude: null,
    geoPrecision: "municipality",
    ...overrides,
  };
}

describe("matchDescobertaSignalsFromIndex", () => {
  it("matches anuncios-meta from the 04:00 index first and leaves only unmatched companies for live checks", () => {
    const matched = company();
    const other = company({
      cnpj: "11222333000181",
      root: "11222333",
      legalName: "SOLARIS RESTAURANTE LTDA",
      tradeName: "SOLARIS GRILL",
      emailDomain: "solarisgrill.example.test",
    });

    const result = matchDescobertaSignalsFromIndex({
      companies: [matched, other],
      signals: ["anuncios-meta"],
      metaAdvertisers: [
        {
          pageName: "Aurora Contabil Online",
          domains: ["aurora-contabil.example.test"],
          adLibraryUrl: "https://www.facebook.com/ads/library/?id=100000000000001",
        },
      ],
    });

    expect(result.indexHits).toEqual([
      {
        cnpj: "12345678000195",
        signal: "anuncios-meta",
        source: "index",
        url: "https://www.facebook.com/ads/library/?id=100000000000001",
        phrase: "Anúncio ativo no índice da Biblioteca de Anúncios da Meta",
      },
    ]);
    expect(result.pendingLiveCnpjs).toEqual(["11222333000181"]);
    expect(result.liveSignals).toEqual(["anuncios-meta"]);
  });

  it("resolves Receita registry signals locally with zero live checks required", () => {
    const recent = company({
      cnpj: "11111111000111",
      root: "11111111",
      openedAt: "2026-11-20",
    });
    const old = company({
      cnpj: "22222222000122",
      root: "22222222",
      openedAt: "2020-05-01",
    });

    const result = matchDescobertaSignalsFromIndex({
      companies: [recent, old],
      signals: ["nova-empresa-aberta"],
      signalWindowDays: 30,
      metaAdvertisers: [],
      now: new Date("2026-11-27T12:00:00.000Z"),
    });

    expect(result.indexHits).toHaveLength(1);
    expect(result.indexHits[0]).toMatchObject({
      cnpj: "11111111000111",
      signal: "nova-empresa-aberta",
      source: "registry",
    });
    expect(result.pendingLiveCnpjs).toEqual([]);
    expect(result.liveSignals).toEqual([]);
  });

  it("respects allSignalsRequired without emitting partial hits for pending or pruned companies", () => {
    const recentMatchedAll = company({
      cnpj: "33333333000133",
      root: "33333333",
      openedAt: "2026-11-20",
      emailDomain: "aurora-contabil.example.test",
    });
    const recentUnmatched = company({
      cnpj: "11111111000111",
      root: "11111111",
      openedAt: "2026-11-20",
      emailDomain: "orbita.example.test",
      legalName: "ORBITA TECH LABS LTDA",
      tradeName: "ORBITA TECH",
    });
    const oldMatched = company({
      cnpj: "12345678000195",
      root: "12345678",
      openedAt: "2020-01-01",
    });

    const result = matchDescobertaSignalsFromIndex({
      companies: [recentMatchedAll, recentUnmatched, oldMatched],
      signals: ["nova-empresa-aberta", "anuncios-meta"],
      allSignalsRequired: true,
      metaAdvertisers: [
        {
          pageName: "Aurora Contabil Online",
          domains: ["aurora-contabil.example.test"],
        },
      ],
      now: new Date("2026-11-27T12:00:00.000Z"),
    });

    // Only recentMatchedAll satisfied BOTH signals locally.
    // oldMatched failed nova-empresa-aberta -> neither indexHit nor pendingLive.
    // recentUnmatched passed nova-empresa-aberta but still needs anuncios-meta -> pendingLive only (no premature indexHit).
    expect(result.indexHits.map((hit) => hit.cnpj)).toEqual(["33333333000133", "33333333000133"]);
    expect(result.pendingLiveCnpjs).toEqual(["11111111000111"]);
    expect(result.liveSignals).toEqual(["anuncios-meta"]);
  });

  it("builds DiscoveryCriteria carrying up to 200 CNPJs and enforces them in fitsRegistry", () => {
    const cnpjs = Array.from({ length: 200 }, (_, i) => `${String(i + 1).padStart(8, "0")}000195`);
    const criteria = buildDescobertaSignalCriteria({
      filters: { states: ["SP"], cnaes: ["6920601"], branch: "matriz", mei: false },
      signals: ["abertura-de-vagas"],
      jobRoles: ["SDR"],
      postedWithin: "7d",
      cnpjs,
    });
    expect(criteria.signal).toBe("abertura-de-vagas");
    expect(criteria.signals).toEqual(["abertura-de-vagas"]);
    expect(criteria.state).toBe("SP");
    expect(criteria.cnaes).toEqual(["6920601"]);
    expect(criteria.jobRoles).toEqual(["SDR"]);
    expect(criteria.postedWithin).toBe("7d");
    expect(criteria.cnpjs).toHaveLength(200);

    expect(
      fitsRegistry(
        {
          name: "Target Co",
          cnpj: "00000001000195",
          state: "SP",
          profile: { cnae: { code: "6920601", description: "Atividades de contabilidade" } },
        },
        criteria,
      ),
    ).toBe(true);
    expect(
      fitsRegistry(
        {
          name: "Unrelated Co",
          cnpj: "99999999000195",
          state: "SP",
          profile: { cnae: { code: "6920601", description: "Atividades de contabilidade" } },
        },
        criteria,
      ),
    ).toBe(false);
    expect(
      fitsRegistry(
        {
          name: "No CNPJ Co",
          state: "SP",
          profile: { cnae: { code: "6920601", description: "Atividades de contabilidade" } },
        },
        criteria,
      ),
    ).toBe(false);
  });
});
