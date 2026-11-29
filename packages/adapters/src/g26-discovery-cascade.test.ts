import {
  CreateRoundInput,
  DISCOVERY_CASCADE_STEPS,
  estimatedAnnualRevenueForSize,
  validatePorteSimplesCombination,
} from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { CascadeDeps } from "./discovery-cascade.js";
import { withRegistryFallback } from "./discovery-factory.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import { discoverySearch, searchInputFromCriteria } from "./discovery-search-tool.js";

function makePrismaStub() {
  const candidates: unknown[] = [];
  return {
    candidates,
    discoveryCandidate: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }: { data: unknown }) => {
        candidates.push(data);
        return { id: `cand-${candidates.length}`, ...(data as object), createdAt: new Date() };
      }),
      update: vi.fn(),
    },
    discoveryExclusion: { findFirst: vi.fn().mockResolvedValue(null) },
    targetAccount: { findFirst: vi.fn().mockResolvedValue(null) },
    targetAccountSignal: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
    discoveryRound: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
  };
}

describe("G26 — Regras porte × Simples Nacional e cascata de descoberta", () => {
  it("bloqueia MEI combinado com 'não optante pelo Simples' retornando erro explícito, nunca lista vazia silenciosa", async () => {
    const prisma = makePrismaStub();
    const providerSearch = vi.fn().mockResolvedValue([]);
    const provider: DiscoveryProvider = { name: "fixture-source", search: providerSearch };
    const credits = {
      organizationOf: vi.fn().mockResolvedValue("org-1"),
      spend: vi.fn(),
      refund: vi.fn(),
    };

    // Case 1: mei=yes + simples=no
    const res1 = await discoverySearch(
      { prisma: prisma as never, provider, credits: credits as never },
      {
        spaceId: "space-g26",
        exactCount: 5,
        cnaes: ["6201501"],
        mei: "yes",
        simples: "no",
      },
    );
    expect(res1.ok).toBe(false);
    expect(res1.stop).toBe(true);
    expect(res1.reason).toBe("mei_requires_simples");
    expect(res1.error).toContain("MEI");
    expect(providerSearch).not.toHaveBeenCalled();
    expect(credits.spend).not.toHaveBeenCalled();

    // Case 2: sizes=["mei"] + simples=no
    const res2 = await discoverySearch(
      { prisma: prisma as never, provider },
      {
        spaceId: "space-g26",
        exactCount: 5,
        cnaes: ["6201501"],
        sizes: ["mei"],
        simples: "no",
      },
    );
    expect(res2.ok).toBe(false);
    expect(res2.reason).toBe("mei_requires_simples");
    expect(providerSearch).not.toHaveBeenCalled();

    // Case 3: sizes=["demais"] + simples=yes
    const res3 = await discoverySearch(
      { prisma: prisma as never, provider },
      {
        spaceId: "space-g26",
        exactCount: 5,
        cnaes: ["6201501"],
        sizes: ["demais"],
        simples: "yes",
      },
    );
    expect(res3.ok).toBe(false);
    expect(res3.reason).toBe("demais_excludes_simples");
    expect(providerSearch).not.toHaveBeenCalled();
  });

  it("permite combinações válidas (ME/EPP com ou sem Simples, MEI optante, Acima de EPP não optante) e valida no CreateRoundInput", () => {
    expect(validatePorteSimplesCombination({ sizes: ["me"], simples: true }).valid).toBe(true);
    expect(validatePorteSimplesCombination({ sizes: ["me"], simples: false }).valid).toBe(true);
    expect(validatePorteSimplesCombination({ sizes: ["epp"], simples: true }).valid).toBe(true);
    expect(validatePorteSimplesCombination({ sizes: ["epp"], simples: false }).valid).toBe(true);
    expect(validatePorteSimplesCombination({ sizes: ["mei"], simples: true }).valid).toBe(true);
    expect(validatePorteSimplesCombination({ sizes: ["demais"], simples: false }).valid).toBe(true);
    const legalMei = validatePorteSimplesCombination({
      sizes: ["mei"],
      cnaes: ["6911701"],
    });
    expect(legalMei.valid).toBe(false);
    if (!legalMei.valid) expect(legalMei.reason).toBe("cnae_prohibited_for_mei");
    expect(
      validatePorteSimplesCombination({ sizes: ["me", "epp"], cnaes: ["6911701"] }).valid,
    ).toBe(true);

    // Contract schema blocks invalid combination on direct UI round creation too
    const invalidRound = CreateRoundInput.safeParse({
      name: "MEI fora do Simples",
      criteria: { query: "padarias", mei: true, simples: false },
    });
    expect(invalidRound.success).toBe(false);
  });

  it("calcula faturamento estimado anual por porte corretamente", () => {
    expect(estimatedAnnualRevenueForSize("mei", 2026)).toMatchObject({
      minBrl: 0,
      maxBrl: 81_000,
    });
    expect(estimatedAnnualRevenueForSize("me", 2026)).toMatchObject({
      minBrl: 81_000,
      maxBrl: 360_000,
    });
    expect(estimatedAnnualRevenueForSize("epp", 2026)).toMatchObject({
      minBrl: 360_000,
      maxBrl: 4_800_000,
    });
    expect(estimatedAnnualRevenueForSize("demais", 2026)).toMatchObject({
      minBrl: 4_800_000,
      maxBrl: null,
    });
  });

  it("teste dourado: executa a cascata completa atividade -> sinais -> localização -> nota Google -> contato -> Receita e retorna todos os campos", async () => {
    const prisma = makePrismaStub();
    const executionOrder: string[] = [];

    const fixtureCompanies: FoundCompany[] = [
      // 1) Dropped at step (c) location: RJ instead of SP
      {
        name: "Fora do Estado Ltda",
        domain: "foradoestado.com.br",
        city: "Rio de Janeiro",
        state: "RJ",
        evidence: { typeId: "crescimento-de-equipes", phrase: "Vaga SDR", source: "google_maps" },
        profile: { rating: 4.8, phone: "+55 21 99999-0001" },
      },
      // 2) Dropped at step (d) Google rating: rating 3.4 < minRating 4.2
      {
        name: "Nota Baixa Logistica",
        domain: "notabaixa.com.br",
        city: "Campinas",
        state: "SP",
        evidence: { typeId: "crescimento-de-equipes", phrase: "Vaga SDR", source: "google_maps" },
        profile: { rating: 3.4, phone: "+55 19 99999-0002" },
      },
      // 3) Kept for review at step (e) contact: a missing phone is not proof the company has none, only what a
      //    filter contradicts is dropped
      {
        name: "Sem Telefone Tech",
        domain: "semtelefone.com.br",
        city: "Campinas",
        state: "SP",
        evidence: { typeId: "crescimento-de-equipes", phrase: "Vaga SDR", source: "google_maps" },
        profile: { rating: 4.7 },
      },
      // 4) Passes (a)-(e), reaches step (f) Receita, passes all filters!
      {
        name: "Horizonte Logistica",
        domain: "horizontelog.com.br",
        city: "Campinas",
        state: "SP",
        evidence: {
          typeId: "crescimento-de-equipes",
          phrase: "Executivo de Vendas",
          source: "google_maps",
        },
        profile: { rating: 4.6, reviews: 42, phone: "+55 19 3200-1000" },
      },
    ];

    const provider: DiscoveryProvider = {
      name: "golden-provider",
      search: vi.fn(async (criteria) => {
        executionOrder.push(
          `provider:activity=${criteria.cnaes?.join(",")}:signal=${criteria.signal ?? "none"}`,
        );
        return fixtureCompanies;
      }),
    };

    const cnpjFinder = {
      find: vi.fn(async (company: { name: string }) => {
        executionOrder.push(`receita_cnpj:${company.name}`);
        if (company.name === "Horizonte Logistica") return "11222333000181";
        return null;
      }),
    };

    const registry = {
      lookup: vi.fn(async (cnpj: string) => {
        executionOrder.push(`receita_lookup:${cnpj}`);
        return {
          cnpj,
          legalName: "HORIZONTE LOGISTICA INTEGRADA LTDA",
          tradeName: "HORIZONTE LOGISTICA",
          status: "ATIVA",
          cnaeCode: "4930202",
          mainActivity: "Transporte rodoviário de carga",
          size: "EMPRESA DE PEQUENO PORTE",
          simples: true,
          mei: false,
          capital: 500_000,
          branch: "matriz" as const,
          openedAt: "2018-04-10",
          partners: 2,
          street: "AV NORTE SUL",
          number: "1200",
          district: "CAMBUI",
          city: "CAMPINAS",
          state: "SP",
          postalCode: "13025320",
        };
      }),
    };

    const cascade: CascadeDeps = { cnpj: cnpjFinder, registry };

    // Use searchInputFromCriteria so we also verify the direct UI -> discoverySearch path
    const uiCriteria = CreateRoundInput.parse({
      name: "Logística Campinas EPP",
      criteria: {
        cnaes: ["4930202"],
        signal: "crescimento-de-equipes",
        jobRoles: ["Executivo de Vendas"],
        state: "SP",
        cities: ["Campinas"],
        minRating: 4.2,
        hasWebsite: true,
        hasPhone: true,
        sizes: ["epp"],
        simples: true,
        branch: "matriz",
        capitalMin: 100_000,
      },
    }).criteria;

    const searchInput = searchInputFromCriteria("space-g26", uiCriteria, 5, {
      savedSearchName: "Logística Campinas EPP",
    });

    const result = await discoverySearch(
      { prisma: prisma as never, provider, cascade },
      searchInput,
    );

    expect(result.ok).toBe(true);
    expect(result.cascadeSteps).toEqual(DISCOVERY_CASCADE_STEPS);
    // Horizonte passes every filter; Sem Telefone has nothing that contradicts them, so it stays for review too.
    expect(result.found).toBe(2);

    // Only the companies that survived (c) location and (d) Google rating hit Receita!
    expect(cnpjFinder.find).toHaveBeenCalledTimes(2);
    expect(cnpjFinder.find).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Horizonte Logistica" }),
      undefined,
    );
    expect(executionOrder[0]).toBe("provider:activity=4930202:signal=crescimento-de-equipes");
    // The Receita step runs after the provider, and a company's lookup follows the search for its CNPJ.
    expect(executionOrder.indexOf("receita_cnpj:Horizonte Logistica")).toBeGreaterThan(0);
    expect(executionOrder.indexOf("receita_lookup:11222333000181")).toBeGreaterThan(
      executionOrder.indexOf("receita_cnpj:Horizonte Logistica"),
    );

    // Verify funnel left counts for steps (c), (d), (e)
    expect(result.funnel?.left.place).toBe(1);
    expect(result.funnel?.left.rating).toBe(1);
    expect(result.funnel?.left.no_site ?? 0).toBe(0);

    // Verify final company carries complete location, CNPJ and all Receita fields
    const company = result.companies.find((item) => item.name === "Horizonte Logistica")!;
    expect(company.cnpj).toBe("11222333000181");
    expect(company.location).toMatchObject({
      city: "Campinas",
      state: "SP",
      postalCode: "13025320",
    });
    expect(company.profile).toMatchObject({
      rating: 4.6,
      phone: "+55 19 3200-1000",
      size: "epp",
      estimatedAnnualRevenue: {
        minBrl: 360_000,
        maxBrl: 4_800_000,
      },
      capital: 500_000,
      simples: true,
      mei: false,
      branch: "matriz",
      registryStatus: "ATIVA",
    });
  });

  it("withRegistryFallback completes partial internet results and updates stats without duplicating CNPJ roots", async () => {
    const streamed: FoundCompany[] = [];
    let reportedStats: SearchStats | undefined;
    const provider = withRegistryFallback({
      routed: { search: vi.fn(async () => []) },
      mapsFirst: {
        search: vi.fn(async (_criteria, _limit, _onCost, onStats) => {
          onStats?.({ returned: 1, named: 1, inPlace: 1, left: { not_in_registry: 2 } });
          return [{ name: "Web Co", cnpj: "11222333000181", domain: "web.com.br" }];
        }),
      },
      registryBase: {
        covers: vi.fn(async () => true),
        search: vi.fn(async () => [
          { name: "Web Co Filial", cnpj: "11222333000262", domain: "web.com.br" },
          { name: "Receita Co", cnpj: "99888777000111", profile: { phone: "1130001111" } },
        ]),
      },
    });

    const found = await provider.search(
      { country: "BR", cnaes: ["4930202"], state: "SP", hasPhone: true },
      2,
      undefined,
      (stats) => {
        reportedStats = stats;
      },
      {
        spaceId: "ws",
        target: 2,
        onFound: async (batch) => {
          streamed.push(...batch);
          return streamed.length;
        },
      },
    );

    expect(found.map((c) => c.cnpj)).toEqual(["11222333000181", "99888777000111"]);
    expect(streamed.map((c) => c.cnpj)).toEqual(["99888777000111"]);
    expect(reportedStats?.returned).toBe(2);
  });

  it("withRegistryFallback recovers transparently from internet/Apify errors when Receita covers the criteria", async () => {
    let reportedStats: SearchStats | undefined;
    const provider = withRegistryFallback({
      routed: { search: vi.fn(async () => []) },
      mapsFirst: {
        search: vi.fn(async () => {
          throw new Error("Apify balance depleted");
        }),
      },
      registryBase: {
        covers: vi.fn(async () => true),
        search: vi.fn(async (_criteria, _limit, _onCost, onStats) => {
          onStats?.({ returned: 1, named: 1, inPlace: 1, left: {} });
          return [{ name: "Local Receita Co", cnpj: "55444333000122" }];
        }),
      },
    });

    const found = await provider.search(
      { country: "BR", cnaes: ["4930202"], state: "SP", hasPhone: true },
      3,
      undefined,
      (stats) => {
        reportedStats = stats;
      },
      { spaceId: "ws", target: 3 },
    );

    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("Local Receita Co");
    expect(reportedStats?.returned).toBe(1);
  });
});
