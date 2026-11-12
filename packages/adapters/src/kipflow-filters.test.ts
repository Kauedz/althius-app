import type { DiscoveryCriteria } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  asksBeyondRegistry,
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
  it("always asks for active head offices", () => {
    const all = conditions({ cnaes: ["4120400"] });
    expect(all).toContainEqual({ situacao_cadastral: "ATIVA" });
    expect(all).toContainEqual({ matriz: true });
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

  it("leaves out the cities and neighborhoods excluded", () => {
    const all = conditions({
      cnaes: ["4120400"],
      state: "SP",
      excludeCities: ["Santos - SP"],
      excludeDistricts: ["Centro"],
    });
    expect(all).toContainEqual({ municipio: { $nin: ["SANTOS"] } });
    expect(all).toContainEqual({ bairro: { $nin: ["CENTRO"] } });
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

  it("asks the head count of the group and the taxation, which the imported registry lacks", () => {
    expect(conditions({ cnaes: ["4120400"], employeesMin: 20, employeesMax: 99 })).toContainEqual({
      qtde_funcionarios_grupo: { $gte: 20, $lte: 99 },
    });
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

  it("asks the opening dates and a site", () => {
    expect(
      conditions({ cnaes: ["4120400"], openedFrom: "2024-01-01", openedTo: "2025-12-31" }),
    ).toContainEqual({ data_inicio_atividade: { $gte: "2024-01-01", $lte: "2025-12-31" } });
    expect(conditions({ cnaes: ["4120400"], hasWebsite: true })).toContainEqual({
      sites: { $exists: true },
    });
    expect(conditions({ cnaes: ["4120400"] }).some((item) => "sites" in item)).toBe(false);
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
    ["another country", { cnaes: ["4120400"], country: "US" }],
  ])("does not answer %s", (_name, own) => {
    expect(kipflowCanAnswer(criteria(own as Partial<DiscoveryCriteria>))).toBe(false);
  });

  it("knows what the imported registry cannot answer", () => {
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], hasWebsite: true }))).toBe(true);
    expect(asksBeyondRegistry(criteria({ cnaes: ["4120400"], employeesMin: 10 }))).toBe(true);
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
