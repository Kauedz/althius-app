import { describe, expect, it } from "vitest";
import { expandJobRoles, jobTitleMatchesRoles } from "./discovery-role-families.js";

describe("discovery job role families", () => {
  it("expands general sales and legal roles into a few job-board terms", () => {
    expect(expandJobRoles(["vendas em geral"])).toEqual(["vendas", "executivo de contas", "SDR"]);
    expect(expandJobRoles(["advogado em geral"])).toEqual([
      "advogado",
      "jurídico",
      "analista jurídico",
    ]);
  });

  it("keeps the expansion within the cap and deduplicates by folded text", () => {
    const roles = expandJobRoles(["Desenvolvedor em geral", "SDR"]);
    expect(roles).toEqual([
      "Desenvolvedor",
      "engenheiro de software",
      "dev",
      "SDR",
      "vendas",
      "executivo de contas",
    ]);
    expect(expandJobRoles(["Vendas", "vendas"])).toEqual(["Vendas", "executivo de contas", "SDR"]);
  });

  it("matches similar sales and legal titles without dropping the exact ones", () => {
    for (const title of [
      "Consultor de vendas",
      "Pré-vendas",
      "Representante comercial",
      "Executivo de contas",
    ]) {
      expect(jobTitleMatchesRoles(title, ["vendas em geral"])).toBe(true);
    }
    for (const title of ["Advogada trabalhista", "Analista Jurídico", "Jurídico"]) {
      expect(jobTitleMatchesRoles(title, ["advogado em geral"])).toBe(true);
    }
    expect(
      jobTitleMatchesRoles("Analista de comércio exterior", ["Analista de comércio exterior"]),
    ).toBe(true);
    expect(jobTitleMatchesRoles("Motorista carreteiro", ["Motorista"])).toBe(true);
  });

  it("rejects unrelated titles, retail traps and seniority mismatches", () => {
    expect(jobTitleMatchesRoles("Gerente de TI", ["Gerente comercial"])).toBe(false);
    expect(jobTitleMatchesRoles("Vendedor de loja", ["vendas em geral"])).toBe(false);
    expect(jobTitleMatchesRoles("Operador de caixa", ["vendas em geral"])).toBe(false);
    expect(jobTitleMatchesRoles("Atendente de vendas", ["vendas em geral"])).toBe(false);
    expect(jobTitleMatchesRoles("Diretor Jurídico", ["Advogado sênior"])).toBe(false);
    expect(jobTitleMatchesRoles("Estagiário Administrativo", ["Motorista"])).toBe(false);
    expect(jobTitleMatchesRoles(undefined, ["vendas"])).toBe(false);
  });
});
