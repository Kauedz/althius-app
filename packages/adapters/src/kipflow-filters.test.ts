import type { DiscoveryCriteria } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  asksBeyondRegistry,
  headcountRanges,
  KIPFLOW_DISCOVERY_COMPANY_BRL,
  kipflowCanAnswer,
  kipflowFilterOf,
  kipflowSearchCostBrl,
  upperPlace,
} from "./kipflow-filters.js";

const criteria = (own: Partial<DiscoveryCriteria>): DiscoveryCriteria =>
  ({ country: "BR", ...own }) as DiscoveryCriteria;

const conditions = (own: Partial<DiscoveryCriteria>) =>
  (kipflowFilterOf(criteria(own)) as { $and: Record<string, unknown>[] }).$and;

describe("the filter a search asks of the company data service", () => {
  it("asks for active companies and only filters matriz when branch is explicitly chosen", () => {
    const all = conditions({ cnaes: ["4120400"] });
    expect(all).toContainEqual({ situacao_cadastral: "ATIVA" });
    expect(all.some((item) => "matriz" in item)).toBe(false);
    expect(conditions({ cnaes: ["4120400"], branch: "matriz" })).toContainEqual({ matriz: true });
    expect(conditions({ cnaes: ["4120400"], branch: "filial" })).toContainEqual({ matriz: false });
  });

  it("asks a seven-digit CNAE as it is and a shorter one as every subclass under it, on the main activity", () => {
    expect(conditions({ cnaes: ["4120400"] })).toContainEqual({
      cnae_principal_subclasse: { $in: [4120400] },
    });
    const prefix = conditions({ cnaes: ["4120"] }).find(
      (item) => "cnae_principal_subclasse" in item,
    ) as {
      cnae_principal_subclasse: { $in: number[] };
    };
    expect(prefix.cnae_principal_subclasse.$in.length).toBeGreaterThan(0);
    expect(
      prefix.cnae_principal_subclasse.$in.every((code) => String(code).startsWith("4120")),
    ).toBe(true);
  });

  it("widens to classes when the activity names too many subclasses", () => {
    const wide = conditions({ cnaes: ["46"] });
    expect(wide.some((item) => "cnae_principal_classe" in item)).toBe(true);
    expect(wide.some((item) => "cnae_principal_subclasse" in item)).toBe(false);
  });

  it("writes places as the service keeps them: upper case, no accents", () => {
    expect(upperPlace("São  Paulo")).toBe("SAO PAULO");
    expect(conditions({ cnaes: ["4120400"], state: "SP", cities: ["São Paulo"] })).toContainEqual({
      municipio: "SAO PAULO",
      sigla_uf: "SP",
    });
    expect(conditions({ cnaes: ["4120400"], state: "SP" })).toContainEqual({ sigla_uf: "SP" });
  });

  it("asks several cities as alternatives, each with its own state when it names one", () => {
    expect(
      conditions({ cnaes: ["4120400"], cities: ["Curitiba - PR", "Campinas - SP"] }),
    ).toContainEqual({
      $or: [
        { municipio: "CURITIBA", sigla_uf: "PR" },
        { municipio: "CAMPINAS", sigla_uf: "SP" },
      ],
    });
  });

  it("leaves out the cities excluded; a neighborhood cannot be asked, so it is not asked", () => {
    const all = conditions({ cnaes: ["4120400"], state: "SP", excludeCities: ["Santos - SP"] });
    expect(all).toContainEqual({ municipio: { $nin: ["SANTOS"] } });
    expect(all.some((item) => "bairro" in item)).toBe(false);
  });

  it("asks size, Simples and MEI in the service's own words", () => {
    expect(conditions({ cnaes: ["4120400"], sizes: ["me", "epp"] })).toContainEqual({
      porte: { $in: ["MICRO EMPRESA", "PEQUENO PORTE"] },
    });
    expect(conditions({ cnaes: ["4120400"], sizes: ["me", "mei"] })).toContainEqual({
      $or: [{ porte: { $in: ["MICRO EMPRESA"] } }, { opcao_pelo_mei: "TRUE" }],
    });
    expect(conditions({ cnaes: ["4120400"], simples: false })).toContainEqual({
      opcao_pelo_simples: "FALSE",
    });
    expect(conditions({ cnaes: ["4120400"], mei: false })).toContainEqual({
      opcao_pelo_mei: "FALSE",
    });
  });

  it("asks the head count of the group by the ranges the service names, which overlap what was asked", () => {
    expect(conditions({ cnaes: ["4120400"], employeesMin: 20, employeesMax: 99 })).toContainEqual({
      faixa_funcionarios_grupo: { $in: ["20 A 49", "50 A 99"] },
    });
    expect(conditions({ cnaes: ["4120400"], employeesMin: 1000 })).toContainEqual({
      faixa_funcionarios_grupo: {
        $in: ["1000 A 1999", "2000 A 4999", "5000 A 9999", "10000 A 29999", "30000 OU MAIS"],
      },
    });
    expect(headcountRanges(undefined, 5)).toEqual(["0", "1", "02 A 05"]);
    expect(headcountRanges(30, 40)).toEqual(["20 A 49"]);
  });

  it("asks the taxation in the service's own words", () => {
    expect(conditions({ cnaes: ["4120400"], taxRegimes: ["presumido", "simples"] })).toContainEqual(
      {
        $or: [
          {
            forma_de_tributacao: {
              $in: ["LUCRO PRESUMIDO", "LUCRO PRESUMIDO/REAL", "LUCRO PRESUMIDO/ARBITRADO"],
            },
          },
          { opcao_pelo_simples: "TRUE" },
        ],
      },
    );
  });

  it("asks the opening dates, and never a site, which the service refuses to filter by", () => {
    expect(
      conditions({ cnaes: ["4120400"], openedFrom: "2024-01-01", openedTo: "2025-12-31" }),
    ).toContainEqual({ data_inicio_atividade: { $gte: "2024-01-01", $lte: "2025-12-31" } });
    const withSite = conditions({ cnaes: ["4120400"], hasWebsite: true });
    expect(withSite.some((item) => "sites" in item)).toBe(false);
    expect(JSON.stringify(withSite)).not.toContain("sites");
  });
});

describe("when the company data service is the one to ask", () => {
  it("answers a search by activity", () => {
    expect(kipflowCanAnswer(criteria({ cnaes: ["4120400"], state: "SP" }))).toBe(true);
  });

  it.each([
    ["a state with no activity", { state: "SP", query: "construtoras" }],
    ["a signal", { cnaes: ["4120400"], signal: "abertura-de-vagas" }],
    ["a map rating", { cnaes: ["4120400"], minRating: 4 }],
    ["map reviews", { cnaes: ["4120400"], minReviews: 10 }],
    ["a phone", { cnaes: ["4120400"], hasPhone: true }],
    ["companies without a site", { cnaes: ["4120400"], hasWebsite: false }],
    ["secondary activities", { cnaes: ["4120400"], cnaeScope: "any" as const }],
    ["a neighborhood", { cnaes: ["4120400"], districts: ["Centro"] }],
    ["a neighborhood left out", { cnaes: ["4120400"], excludeDistricts: ["Centro"] }],
    ["another country", { cnaes: ["4120400"], country: "US" }],
  ])("does not answer %s", (_name, own) => {
    expect(kipflowCanAnswer(criteria(own as Partial<DiscoveryCriteria>))).toBe(false);
  });

  it("knows what the imported registry cannot answer", () => {
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], hasWebsite: true }))).toBe(true);
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], employeesMin: 10 }))).toBe(false);
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], taxRegimes: ["real"] }))).toBe(true);
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], taxRegimes: ["simples"] }))).toBe(
      false,
    );
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], sizes: ["me"], simples: true }))).toBe(
      false,
    );
  });
});

describe("what a search costs before it runs", () => {
  it("is the price of a company with its address and site, by the number asked", () => {
    expect(KIPFLOW_DISCOVERY_COMPANY_BRL).toBeCloseTo(0.12, 10);
    expect(kipflowSearchCostBrl(10)).toBe(1.2);
    expect(kipflowSearchCostBrl(0)).toBe(0);
    expect(kipflowSearchCostBrl(-3)).toBe(0);
  });
});
