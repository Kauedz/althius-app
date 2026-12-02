import { emptyIcpGrifo } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { DEFAULT_DESCOBERTA_FILTERS } from "./filters-model";
import { applyDescobertaFiltersToIcp, icpToDescobertaFilters } from "./icp-filters";

describe("icpToDescobertaFilters", () => {
  it("returns hasCriteria=false for an empty ICP", () => {
    const result = icpToDescobertaFilters(emptyIcpGrifo());
    expect(result.hasCriteria).toBe(false);
    expect(result.filters).toEqual(DEFAULT_DESCOBERTA_FILTERS);
  });

  it("maps segment, CNAE, multiple states, macro-region, employees, revenue, and size", () => {
    const icp = emptyIcpGrifo();
    icp.organizacaoAlvo.segmentoIndustria = "Logística e transporte, CNAE 4930";
    icp.organizacaoAlvo.regiaoAtuacao = "SP, Paraná e Sudeste";
    icp.organizacaoAlvo.numeroColaboradores = "50 a 500";
    icp.organizacaoAlvo.receitaAnual = "R$ 5M a 50M";
    icp.organizacaoAlvo.tipoEmpresa = "Médio porte B2B";

    const result = icpToDescobertaFilters(icp);
    expect(result.hasCriteria).toBe(true);
    expect(result.filters.segments).toContain("logistics");
    expect(result.filters.primaryCnaes).toEqual(["4930"]);
    expect(result.filters.states).toEqual(["SP", "PR"]);
    expect(result.filters.regions).toEqual(["Sudeste"]);
    expect(result.filters.employeesMinInput).toBe("50");
    expect(result.filters.employeesMaxInput).toBe("500");
    expect(result.filters.revenueMinInput).toBe("5M");
    expect(result.filters.revenueMaxInput).toBe("50M");
    expect(result.filters.sizes).toEqual(["demais"]);
    expect(result.summary).toContain("Logística e transporte");
    expect(result.summary).toContain("SP, PR");
  });

  it("round-trips Descoberta filters back into ICP without erasing buyer or personas", () => {
    const current = emptyIcpGrifo();
    current.perfilConsumidor.cargoFuncao = "Diretor Comercial";
    current.personas.decision_maker.cargoFuncao = "VP de Vendas";

    const updated = applyDescobertaFiltersToIcp(current, {
      ...DEFAULT_DESCOBERTA_FILTERS,
      segments: ["software"],
      states: ["SP", "SC"],
      employeesMinInput: "20",
      employeesMaxInput: "200",
      revenueMinInput: "2M",
      sizes: ["epp", "demais"],
    });

    expect(updated.organizacaoAlvo.segmentoIndustria).toBe("Tecnologia e software");
    expect(updated.organizacaoAlvo.regiaoAtuacao).toBe("SP, SC");
    expect(updated.organizacaoAlvo.numeroColaboradores).toBe("20 a 200");
    expect(updated.organizacaoAlvo.receitaAnual).toBe("Acima de R$ 2M");
    expect(updated.organizacaoAlvo.tipoEmpresa).toContain("EPP");
    expect(updated.perfilConsumidor.cargoFuncao).toBe("Diretor Comercial");
    expect(updated.personas.decision_maker.cargoFuncao).toBe("VP de Vendas");
  });
});
