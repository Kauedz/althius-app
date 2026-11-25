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
    legalIdentifier: "11222333000181",
    location: {
      city: "Campinas",
      state: "SP",
      district: "Centro",
      country: "BR",
      source: "manual",
    },
    employees: null,
    taxRegime: "simples",
    profile: {
      rating: 4.6,
      phone: "(19) 3333-4444",
      size: "me",
      cnae: { code: "4120400", description: "Construção de edifícios" },
      secondaryCnaes: [{ code: "4930202", description: "Transporte rodoviário de carga" }],
      branch: "matriz",
      openedAt: "2015-03-02",
      simples: true,
      mei: false,
    },
    status: "new",
    source: "round",
    createdAt: "2026-11-06T12:00:00.000Z",
    ...over,
  }) as Candidate;

describe("the choices as a search", () => {
  it("describes a search by a CNAE, a segment, or a signal with its roles", () => {
    expect(describesSearch(NO_FILTERS)).toBe(false);
    expect(describesSearch(choose({ cnaes: ["0111301"] }))).toBe(true);
    expect(describesSearch(choose({ segment: "construction" }))).toBe(true);
    expect(describesSearch(choose({ signal: "abertura-de-vagas" }))).toBe(false);
    expect(describesSearch(choose({ signal: "abertura-de-vagas", roles: ["Comprador"] }))).toBe(
      true,
    );
    expect(describesSearch(choose({ query: "importadoras" }))).toBe(true);
    expect(describesSearch(choose({ query: "a" }))).toBe(false);
    expect(criteriaOf(choose({ query: "  importadoras  " }))).toEqual({
      query: "importadoras",
      country: "BR",
    });
    expect(filtersOf({ query: "importadoras", country: "BR" }).query).toBe("importadoras");
  });

  it("turns every choice into the criteria of the search, and back again", () => {
    const filters = choose({
      cnaes: ["4120400"],
      cnaeScope: "primary",
      state: "SP",
      cities: ["Campinas"],
      districts: ["Centro"],
      excludeCities: ["Sumaré"],
      excludeDistricts: ["Cambuí"],
      sizes: ["me", "epp"],
      branch: "matriz",
      openedFrom: "2010-01-01",
      openedTo: "2020-12-31",
      simples: "yes",
      minRating: 4,
      hasWebsite: true,
      hasPhone: true,
    });
    const criteria = criteriaOf(filters);
    expect(criteria).toEqual({
      cnaes: ["4120400"],
      cnaeScope: "primary",
      state: "SP",
      cities: ["Campinas"],
      districts: ["Centro"],
      excludeCities: ["Sumaré"],
      excludeDistricts: ["Cambuí"],
      sizes: ["me", "epp"],
      branch: "matriz",
      openedFrom: "2010-01-01",
      openedTo: "2020-12-31",
      simples: true,
      minRating: 4,
      hasWebsite: true,
      hasPhone: true,
      country: "BR",
    });
    expect(filtersOf({ ...criteria, country: "BR" })).toEqual(filters);
  });

  it("keeps posting recency only for job-posting signals, and restores it", () => {
    const filters = choose({
      signal: "abertura-de-vagas",
      roles: ["SDR"],
      postedWithin: "24h",
    });
    const criteria = criteriaOf(filters);
    expect(criteria.postedWithin).toBe("24h");
    expect(filtersOf({ ...criteria, country: "BR" })).toEqual(filters);

    const nonJobs = choose({ signal: "licitacoes", postedWithin: "24h" });
    expect(criteriaOf(nonJobs)).not.toHaveProperty("postedWithin");
    expect(anyFilter(choose({ postedWithin: "24h" }))).toBe(true);
  });

  it("folds the MEI choice of an older search into its sizes, since the MEI is the smallest size", () => {
    const only = filtersOf({ cnaes: ["4120400"], mei: true, country: "BR" });
    expect(only.sizes).toEqual(["mei"]);
    expect(only.mei).toBe("");
    expect(filtersOf({ cnaes: ["4120400"], mei: false, country: "BR" }).sizes).toEqual([
      "me",
      "epp",
      "demais",
    ]);
    expect(
      filtersOf({ cnaes: ["4120400"], mei: false, sizes: ["mei", "me"], country: "BR" }).sizes,
    ).toEqual(["me"]);
    expect(filtersOf({ cnaes: ["4120400"], country: "BR" }).sizes).toEqual([]);
  });

  it("writes down no source: each search picks the registry, the map or a signal's own source as it needs", () => {
    expect(criteriaOf(choose({ cnaes: ["4299599"], state: "SP" }))).not.toHaveProperty("via");
    expect(criteriaOf(choose({ signal: "licitacoes" }))).not.toHaveProperty("via");
  });

  it("knows when nothing was picked", () => {
    expect(anyFilter(NO_FILTERS)).toBe(false);
    expect(anyFilter(choose({ hasPhone: true }))).toBe(true);
    expect(anyFilter(choose({ simples: "no" }))).toBe(true);
    expect(anyFilter(choose({ minRating: 4 }))).toBe(true);
  });
});

describe("the choices over the companies found", () => {
  it("keeps a company that fits every choice", () => {
    expect(
      fits(
        company(),
        choose({
          state: "SP",
          cities: ["campinas"],
          districts: ["centro"],
          sizes: ["me"],
          cnaes: ["41"],
          branch: "matriz",
          openedFrom: "2015-01-01",
          simples: "yes",
          mei: "no",
          minRating: 4.5,
        }),
      ),
    ).toBe(true);
  });

  it("finds a CNAE among the secondary ones too, unless only the main one counts", () => {
    expect(fits(company(), choose({ cnaes: ["4930202"] }))).toBe(true);
    expect(fits(company(), choose({ cnaes: ["4930202"], cnaeScope: "primary" }))).toBe(false);
  });

  it("drops a company of another place, size, CNAE, office, age, Simples, MEI or rating", () => {
    expect(fits(company(), choose({ state: "PE" }))).toBe(false);
    expect(fits(company(), choose({ cities: ["Sorocaba"] }))).toBe(false);
    expect(fits(company(), choose({ districts: ["Cambuí"] }))).toBe(false);
    expect(fits(company(), choose({ excludeCities: ["Campinas"] }))).toBe(false);
    expect(fits(company(), choose({ excludeDistricts: ["centro"] }))).toBe(false);
    expect(fits(company(), choose({ sizes: ["demais"] }))).toBe(false);
    expect(fits(company(), choose({ cnaes: ["47"] }))).toBe(false);
    expect(fits(company(), choose({ branch: "filial" }))).toBe(false);
    expect(fits(company(), choose({ openedTo: "2014-12-31" }))).toBe(false);
    expect(fits(company(), choose({ simples: "no" }))).toBe(false);
    expect(fits(company(), choose({ mei: "yes" }))).toBe(false);
    expect(fits(company(), choose({ minRating: 4.8 }))).toBe(false);
  });

  it("shows only companies the registry confirmed once a registry choice is made", () => {
    const unconfirmed = company({ legalIdentifier: null });
    expect(fits(unconfirmed, NO_FILTERS)).toBe(true);
    expect(fits(unconfirmed, choose({ state: "SP" }))).toBe(true);
    for (const choice of [
      { cnaes: ["41"] },
      { sizes: ["me" as const] },
      { branch: "matriz" as const },
      { openedFrom: "2015-01-01" },
      { simples: "yes" as const },
      { mei: "no" as const },
    ]) {
      expect(fits(unconfirmed, choose(choice))).toBe(false);
    }
  });

  it("drops candidates lacking required place, capital, signal or contact details", () => {
    const silent = company({ location: null, profile: null });
    expect(fits(silent, choose({ state: "PE", cities: ["Recife"] }))).toBe(false);
    expect(fits(silent, choose({ districts: ["Centro"] }))).toBe(false);
    expect(fits(silent, choose({ hasPhone: true }))).toBe(false);
    expect(fits(company({ domain: null }), choose({ hasWebsite: true }))).toBe(false);
    expect(fits(company(), choose({ cities: ["Campinas - SP"] }))).toBe(true);
    expect(fits(company(), choose({ cities: ["Campinas - MG"] }))).toBe(false);
    expect(fits(company(), choose({ capitalMin: 50_000 }))).toBe(false);
    expect(
      fits(
        company({ profile: { ...company().profile, capital: 100_000 } }),
        choose({ capitalMin: 50_000 }),
      ),
    ).toBe(true);
    expect(
      fits(
        company({
          evidence: { typeId: "anuncios-meta", phrase: "Ad", source: "anuncios" },
        }),
        choose({ signal: "licitacoes" }),
      ),
    ).toBe(false);
  });
});
