import type { DescobertaCompany, IcpFirmographics } from "@althius/contracts";
import { toDiscoveryCriteria } from "@althius/contracts";
import type { CnpjBaseQuery, IcpCountCacheEntry, PrismaClient } from "@althius/db";
import { IcpValidationError } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { companyBaseQueryOf } from "./descoberta-query.js";
import {
  canUseTamMapAggregate,
  compileIcpCriteria,
  countTamCompanies,
  discoveryCriteriaToCompanyBaseFilter,
  extractTamFilter,
  previewIcpCounts,
} from "./icp-compiler.js";

const makeCompany = (overrides: Partial<DescobertaCompany> = {}): DescobertaCompany => ({
  cnpj: "12345678000190",
  root: "12345678",
  legalName: "ACME LOGISTICA LTDA",
  tradeName: "Acme Logística",
  headOffice: true,
  cnae: "4930202",
  state: "SP",
  city: "São Paulo",
  cityCode: "3550308",
  district: "Centro",
  postalCode: "01001000",
  street: "Av Paulista",
  number: "100",
  openedAt: "2020-01-10",
  capital: 500_000,
  size: "03",
  simples: false,
  mei: false,
  phone: "11999998888",
  emailDomain: "acme.com.br",
  latitude: null,
  longitude: null,
  geoPrecision: "none",
  website: null,
  instagram: null,
  linkedin: null,
  facebook: null,
  ...overrides,
});

describe("ICP compiler", () => {
  it("maps every relevant DiscoveryCriteria field explicitly to the exact CnpjBaseQuery produced by companyBaseQueryOf", () => {
    const firmographics: IcpFirmographics = {
      cnaes: ["4930-2/02"],
      cnaeScope: "primary",
      state: "SP",
      cities: ["São Paulo", "Campinas"],
      excludeCities: ["Santos"],
      sizes: ["epp", "me"],
      capitalMin: 100_000,
      capitalMax: 5_000_000,
      simples: true,
      mei: false,
      employeesMin: 10,
      employeesMax: 200,
      branch: "matriz",
      openedFrom: "2018-01-01",
      openedTo: "2025-12-31",
      situations: ["02"],
      country: "BR",
    };

    const criteria = toDiscoveryCriteria(firmographics);
    const filter = discoveryCriteriaToCompanyBaseFilter(criteria);
    const expectedQuery = companyBaseQueryOf(filter, {
      knownRoots: ["11111111", "22222222"],
      limit: 20,
    });

    const compiled = compileIcpCriteria(firmographics, {
      spaceId: "space-1",
      knownRoots: ["22222222", "11111111"],
      icpId: "icp-1",
      icpVersion: 3,
      limit: 20,
    });

    expect(compiled.icpError).toBeNull();
    expect(compiled.icpQuery).toEqual(expectedQuery);
    expect(compiled.icpQuery).toMatchObject({
      cnaes: ["4930202"],
      anyCnae: false,
      state: "SP",
      cityKeys: ["sao paulo", "campinas"],
      excludeCityKeys: ["santos"],
      sizes: ["epp", "me"],
      capitalMin: 100_000,
      capitalMax: 5_000_000,
      simples: true,
      mei: false,
      employeesMin: 10,
      employeesMax: 200,
      headOffice: true,
      openedFrom: "2018-01-01",
      openedTo: "2025-12-31",
      situations: ["02"],
      knownRoots: ["11111111", "22222222"],
      limit: 20,
    });

    // TAM keeps only market fields and strips porte, capital, simples, mei, employees, branch, dates, and knownRoots.
    const tamFilter = extractTamFilter(compiled.firmographics);
    expect(tamFilter).toEqual({
      cnaes: ["4930202"],
      cnaeScope: "primary",
      state: "SP",
      cities: ["São Paulo", "Campinas"],
      excludeCities: ["Santos"],
      situations: ["02"],
    });
    expect(compiled.tamQuery.sizes).toEqual([]);
    expect(compiled.tamQuery.capitalMin).toBeUndefined();
    expect(compiled.tamQuery.simples).toBeUndefined();
    expect(compiled.tamQuery.mei).toBeUndefined();
    expect(compiled.tamQuery.employeesMin).toBeUndefined();
    expect(compiled.tamQuery.headOffice).toBeUndefined();
    expect(compiled.tamQuery.knownRoots).toEqual([]);
  });

  it("rejects ICP count for incomplete drafts while still compiling and counting TAM from market fields", async () => {
    const draft = { state: "SP", country: "BR" };
    const compiled = compileIcpCriteria(draft, { spaceId: "space-1" });

    expect(compiled.icpQuery).toBeNull();
    expect(compiled.icpError).toBeTruthy();
    expect(compiled.tamQuery.state).toBe("SP");
    expect(compiled.tamQuery.situations).toEqual(["02"]);
    expect(canUseTamMapAggregate(compiled.tamQuery)).toBe(true);

    const mapCountByState = vi.fn(async () => [{ state: "SP", count: 420_000n }]);
    const countDescoberta = vi.fn(async () => ({ total: 10_000, exact: false, atLeast: true }));
    const tam = await countTamCompanies({} as PrismaClient, compiled.tamQuery, {
      mapCountByState,
      countDescoberta,
    });
    expect(tam).toEqual({ total: 420_000, exact: true, fromMapAggregate: true });
    expect(mapCountByState).toHaveBeenCalledTimes(1);
    expect(countDescoberta).not.toHaveBeenCalled();

    // Full preview rejects incomplete draft with IcpValidationError.
    await expect(
      previewIcpCounts(
        {} as PrismaClient,
        { spaceId: "space-1", firmographics: draft },
        {
          knownCnpjRoots: vi.fn(async () => []),
          mapCountByState,
          countDescoberta,
          searchDescoberta: vi.fn(async () => ({ items: [], nextCursor: null })),
        },
      ),
    ).rejects.toBeInstanceOf(IcpValidationError);
  });

  it("uses pre-aggregated map counts fast path for UF+CNAE TAM and falls back to countDescoberta when needed", async () => {
    const ufCnae = compileIcpCriteria(
      { state: "SP", cnaes: ["6201501"], cnaeScope: "primary", country: "BR" },
      { spaceId: "space-1" },
    );
    expect(canUseTamMapAggregate(ufCnae.tamQuery)).toBe(true);

    // Fast path succeeds.
    const mapOk = vi.fn(async () => [{ state: "SP", count: 12_345n }]);
    const fallbackNever = vi.fn(async () => ({ total: 999, exact: true }));
    const fast = await countTamCompanies({} as PrismaClient, ufCnae.tamQuery, {
      mapCountByState: mapOk,
      countDescoberta: fallbackNever,
    });
    expect(fast.total).toBe(12_345);
    expect(fast.exact).toBe(true);
    expect(fast.fromMapAggregate).toBe(true);
    expect(fallbackNever).not.toHaveBeenCalled();

    // Fast path errors -> graceful fallback to countDescoberta.
    const mapFail = vi.fn(async () => {
      throw new Error("timeout");
    });
    const fallbackUsed = vi.fn(async () => ({ total: 10_000, exact: false, atLeast: true }));
    const recovered = await countTamCompanies({} as PrismaClient, ufCnae.tamQuery, {
      mapCountByState: mapFail,
      countDescoberta: fallbackUsed,
    });
    expect(recovered).toEqual({
      total: 10_000,
      exact: false,
      atLeast: true,
      fromMapAggregate: false,
    });

    // City filter cannot use state map aggregates -> goes straight to countDescoberta.
    const withCity = compileIcpCriteria(
      { state: "SP", cities: ["Campinas"], cnaes: ["6201501"], country: "BR" },
      { spaceId: "space-1" },
    );
    expect(canUseTamMapAggregate(withCity.tamQuery)).toBe(false);
  });

  it("subtracts workspace knownRoots (accounts + exclusions + candidates) from ICP count and returns compact sample", async () => {
    const firmographics: IcpFirmographics = {
      state: "SP",
      cnaes: ["4930202"],
      cnaeScope: "primary",
      sizes: ["epp"],
      country: "BR",
    };

    const allCompanies = [
      makeCompany({ cnpj: "11111111000101", root: "11111111", tradeName: "Conta Existente" }),
      makeCompany({ cnpj: "22222222000101", root: "22222222", tradeName: "Excluída" }),
      makeCompany({ cnpj: "33333333000101", root: "33333333", tradeName: "Nova Empresa 1" }),
      makeCompany({
        cnpj: "44444444000101",
        root: "44444444",
        tradeName: null,
        legalName: "NOVA 2 SA",
      }),
    ];

    const knownRoots = ["11111111", "22222222"];
    const matching = (query: CnpjBaseQuery) =>
      allCompanies.filter((company) => !query.knownRoots.includes(company.root));

    const result = await previewIcpCounts(
      {} as PrismaClient,
      { spaceId: "space-1", firmographics, icpId: "icp-1", icpVersion: 1 },
      {
        knownCnpjRoots: vi.fn(async () => knownRoots),
        mapCountByState: vi.fn(async () => [{ state: "SP", count: BigInt(allCompanies.length) }]),
        countDescoberta: vi.fn(async (_db, query) => ({
          total: matching(query).length,
          exact: true,
        })),
        searchDescoberta: vi.fn(async (_db, query) => ({
          items: matching(query).slice(0, query.limit),
          nextCursor: null,
        })),
        getIcpCountCache: vi.fn(async () => null),
        upsertIcpCountCache: vi.fn(async (_db, _spaceId, entry, opts) => ({
          criteriaHash: entry.criteriaHash,
          icpId: entry.icpId ?? null,
          icpVersion: entry.icpVersion ?? null,
          tam: entry.tam,
          icp: entry.icp,
          excluded: entry.excluded,
          exact: entry.exact,
          sample: entry.sample,
          computedAt: (opts?.now ?? new Date()).toISOString(),
          expiresAt: new Date((opts?.now ?? new Date()).getTime() + 900_000).toISOString(),
        })),
        now: () => new Date("2026-12-03T12:00:00.000Z"),
      },
    );

    expect(result.tam).toBe(4);
    expect(result.icp).toBe(2);
    expect(result.excluded).toBe(2);
    expect(result.exact).toBe(true);
    expect(result.cached).toBe(false);
    expect(result.sample).toEqual([
      {
        cnpj: "33333333000101",
        root: "33333333",
        name: "Nova Empresa 1",
        state: "SP",
        city: "São Paulo",
        cnae: "4930202",
        size: "03",
      },
      {
        cnpj: "44444444000101",
        root: "44444444",
        name: "NOVA 2 SA",
        state: "SP",
        city: "São Paulo",
        cnae: "4930202",
        size: "03",
      },
    ]);
    // Compact sample never leaks unmasked phone or emailDomain.
    expect("phone" in (result.sample[0] ?? {})).toBe(false);
    expect("emailDomain" in (result.sample[0] ?? {})).toBe(false);
  });

  it("hits cache for same criteria hash, recomputes after expiry, and misses on version/firmographics/space change", async () => {
    const store = new Map<string, IcpCountCacheEntry>();
    let currentTime = new Date("2026-12-03T12:00:00.000Z");

    const mapCountByState = vi.fn(async () => [{ state: "SP", count: 500n }]);
    const countDescoberta = vi.fn(async () => ({ total: 120, exact: true }));
    const searchDescoberta = vi.fn(async () => ({
      items: [makeCompany()],
      nextCursor: null,
    }));

    const deps = {
      knownCnpjRoots: vi.fn(async () => ["99999999"]),
      mapCountByState,
      countDescoberta,
      searchDescoberta,
      getIcpCountCache: vi.fn(
        async (_db: unknown, spaceId: string, hash: string, now = new Date()) => {
          const entry = store.get(`${spaceId}:${hash}`);
          if (!entry) return null;
          return new Date(entry.expiresAt).getTime() > now.getTime() ? entry : null;
        },
      ),
      upsertIcpCountCache: vi.fn(
        async (
          _db: unknown,
          spaceId: string,
          entry: {
            criteriaHash: string;
            icpId?: string | null;
            icpVersion?: number | null;
            tam: number;
            icp: number;
            excluded: number;
            exact: boolean;
            sample: IcpCountCacheEntry["sample"];
          },
          opts?: { now?: Date; ttlMs?: number },
        ) => {
          const computedAt = opts?.now ?? new Date();
          const saved: IcpCountCacheEntry = {
            criteriaHash: entry.criteriaHash,
            icpId: entry.icpId ?? null,
            icpVersion: entry.icpVersion ?? null,
            tam: entry.tam,
            icp: entry.icp,
            excluded: entry.excluded,
            exact: entry.exact,
            sample: entry.sample,
            computedAt: computedAt.toISOString(),
            expiresAt: new Date(
              computedAt.getTime() + (opts?.ttlMs ?? 15 * 60 * 1000),
            ).toISOString(),
          };
          store.set(`${spaceId}:${entry.criteriaHash}`, saved);
          return saved;
        },
      ),
      now: () => currentTime,
    };

    const baseInput = {
      spaceId: "space-1",
      firmographics: { state: "SP", cnaes: ["4930202"], country: "BR" },
      icpId: "icp-1",
      icpVersion: 1,
    };

    // 1. Cold miss computes and caches.
    const first = await previewIcpCounts({} as PrismaClient, baseInput, deps);
    expect(first.cached).toBe(false);
    expect(countDescoberta).toHaveBeenCalledTimes(1);

    // 2. Hit within 15-min TTL avoids recomputation.
    currentTime = new Date("2026-12-03T12:10:00.000Z");
    const second = await previewIcpCounts({} as PrismaClient, baseInput, deps);
    expect(second.cached).toBe(true);
    expect(second.tam).toBe(500);
    expect(second.icp).toBe(120);
    expect(countDescoberta).toHaveBeenCalledTimes(1);

    // 3. After 15-min TTL expiry, recomputes and refreshes cache.
    currentTime = new Date("2026-12-03T12:16:00.000Z");
    const third = await previewIcpCounts({} as PrismaClient, baseInput, deps);
    expect(third.cached).toBe(false);
    expect(countDescoberta).toHaveBeenCalledTimes(2);

    // 4. Version bump changes criteriaHash and misses cache.
    const fourth = await previewIcpCounts(
      {} as PrismaClient,
      { ...baseInput, icpVersion: 2 },
      deps,
    );
    expect(fourth.cached).toBe(false);
    expect(countDescoberta).toHaveBeenCalledTimes(3);

    // 5. Firmographics change misses cache.
    const fifth = await previewIcpCounts(
      {} as PrismaClient,
      { ...baseInput, firmographics: { state: "RJ", cnaes: ["4930202"], country: "BR" } },
      deps,
    );
    expect(fifth.cached).toBe(false);
    expect(countDescoberta).toHaveBeenCalledTimes(4);

    // 6. Different spaceId never sees space-1's cache entry.
    const otherSpace = await previewIcpCounts(
      {} as PrismaClient,
      { ...baseInput, spaceId: "space-2" },
      deps,
    );
    expect(otherSpace.cached).toBe(false);
    expect(countDescoberta).toHaveBeenCalledTimes(5);
  });
});
