import { describe, expect, it } from "vitest";
import { checkRoleCnaePlausibility } from "./role-cnae-plausibility.js";

describe("role and CNAE plausibility", () => {
  it("blocks a tech lead in a restaurant instead of spending a search", () => {
    const check = checkRoleCnaePlausibility({
      signal: "abertura-de-vagas",
      jobRoles: ["Tech Lead"],
      cnaes: ["56.10-1"],
    });
    expect(check).toMatchObject({
      status: "implausible",
      score: 0,
      reason: "implausible_sector",
      divisions: ["56"],
      families: ["technology"],
    });
    expect(check?.suggestions).toContain("Gerente de restaurante");
  });

  it("blocks a tech role at a law firm", () => {
    expect(
      checkRoleCnaePlausibility({
        signal: "abertura-de-vagas",
        roles: ["Desenvolvedor"],
        cnaes: ["69.11-7"],
      }),
    ).toMatchObject({ status: "implausible", score: 0, divisions: ["69"] });
  });

  it("accepts a tech lead in a software company", () => {
    expect(
      checkRoleCnaePlausibility({
        signal: "abertura-de-vagas",
        roles: ["Tech Lead"],
        cnaes: ["62.01-5"],
      }),
    ).toMatchObject({ status: "ok", score: 3 });
  });

  it("warns but keeps a low-fit sales search", () => {
    expect(
      checkRoleCnaePlausibility({
        signal: "abertura-de-vagas",
        roles: ["Executivo de vendas"],
        cnaes: ["56.10-1"],
      }),
    ).toMatchObject({ status: "low", score: 1 });
  });

  it("uses the best division when a search has more than one CNAE", () => {
    expect(
      checkRoleCnaePlausibility({
        signal: "abertura-de-vagas",
        roles: ["Tech Lead"],
        cnaes: ["56.10-1", "62.01-5"],
      }),
    ).toMatchObject({ status: "ok", score: 3 });
  });

  it("leaves non-job searches and unrecognized roles alone", () => {
    expect(
      checkRoleCnaePlausibility({
        signal: "nova-empresa-aberta",
        roles: ["Tech Lead"],
        cnaes: ["56.10-1"],
      }),
    ).toBeUndefined();
    expect(
      checkRoleCnaePlausibility({
        signal: "abertura-de-vagas",
        roles: ["Motorista"],
        cnaes: ["56.10-1"],
      }),
    ).toBeUndefined();
  });
});
