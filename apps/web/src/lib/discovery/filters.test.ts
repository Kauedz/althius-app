import type { Candidate } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  anyFilter,
  criteriaOf,
  type DiscoveryFilters,
  describesSearch,
  filtersOf,
  fits,
  NO_FILTERS,
} from "./filters";

const choose = (over: Partial<DiscoveryFilters>): DiscoveryFilters => ({ ...NO_FILTERS, ...over });

const company = (over: Partial<Candidate> = {}): Candidate =>
  ({
    id: "c1",
    name: "Construtora Alfa",
    domain: "alfa.example",
    location: { city: "Campinas", state: "SP", country: "BR", source: "manual" },
    employees: 40,
    taxRegime: "simples",
    profile: {
      rating: 4.6,
      phone: "(19) 3333-4444",
      size: "me",
      cnae: { code: "4120400", description: "Construção de edifícios" },
    },
    status: "new",
    source: "round",
    createdAt: "2026-11-06T12:00:00.000Z",
    ...over,
  }) as Candidate;

describe("the choices as a search", () => {
  it("describes a search by a segment, or by a signal with its roles", () => {
    expect(describesSearch(NO_FILTERS)).toBe(false);
    expect(describesSearch(choose({ segment: "construction" }))).toBe(true);
    expect(describesSearch(choose({ signal: "abertura-de-vagas" }))).toBe(false);
    expect(describesSearch(choose({ signal: "abertura-de-vagas", roles: ["Comprador"] }))).toBe(
      true,
    );
  });

  it("turns every choice into the criteria of the search, and back again", () => {
    const filters = choose({
      segment: "construction",
      state: "SP",
      cities: ["Campinas"],
      sizes: ["me", "epp"],
      regimes: ["simples"],
      cnaes: ["4120"],
      minRating: 4,
      hasWebsite: true,
      hasPhone: true,
      employeesMin: 10,
    });
    const criteria = criteriaOf(filters, "apify");
    expect(criteria).toEqual({
      segment: "construction",
      industry: "Construction",
      query: "construção civil obras construtora",
      state: "SP",
      cities: ["Campinas"],
      employeesMin: 10,
      taxRegimes: ["simples"],
      sizes: ["me", "epp"],
      cnaes: ["4120"],
      minRating: 4,
      hasWebsite: true,
      hasPhone: true,
      via: "apify",
      country: "BR",
    });
    expect(filtersOf({ ...criteria, country: "BR" })).toEqual({
      ...filters,
      employeesMax: undefined,
    });
  });

  it("knows when nothing was picked", () => {
    expect(anyFilter(NO_FILTERS)).toBe(false);
    expect(anyFilter(choose({ hasPhone: true }))).toBe(true);
    expect(anyFilter(choose({ employeesMin: 0 }))).toBe(true);
  });
});

describe("the choices over the companies found", () => {
  it("keeps a company that fits every choice", () => {
    expect(
      fits(
        company(),
        choose({ state: "SP", cities: ["campinas"], sizes: ["me"], cnaes: ["41"], minRating: 4.5 }),
      ),
    ).toBe(true);
  });

  it("drops a company another state, city, size, CNAE, regime or rating", () => {
    expect(fits(company(), choose({ state: "PE" }))).toBe(false);
    expect(fits(company(), choose({ cities: ["Sorocaba"] }))).toBe(false);
    expect(fits(company(), choose({ sizes: ["demais"] }))).toBe(false);
    expect(fits(company(), choose({ cnaes: ["47"] }))).toBe(false);
    expect(fits(company(), choose({ regimes: ["real"] }))).toBe(false);
    expect(fits(company(), choose({ minRating: 4.8 }))).toBe(false);
    expect(fits(company(), choose({ employeesMax: 20 }))).toBe(false);
  });

  it("keeps a company that does not say, except for a site or phone asked for", () => {
    const silent = company({ location: null, employees: null, taxRegime: null, profile: null });
    expect(
      fits(silent, choose({ state: "PE", sizes: ["demais"], cnaes: ["47"], regimes: ["real"] })),
    ).toBe(true);
    expect(fits(silent, choose({ hasPhone: true }))).toBe(false);
    expect(fits(company({ domain: null }), choose({ hasWebsite: true }))).toBe(false);
  });
});
