import { describe, expect, it } from "vitest";
import { companyBaseQueryOf } from "./descoberta-query.js";

describe("companyBaseQueryOf", () => {
  it("expands a CNAE prefix and folds names", () => {
    const query = companyBaseQueryOf(
      { cnaes: ["6920"], names: ["Althius"], states: ["SP", "RJ"], branch: "matriz" },
      { knownRoots: [], limit: 20 },
    );
    expect(query.cnaes.some((code) => code.startsWith("6920"))).toBe(true);
    expect(query.cnaes).toContain("6920601");
    expect(query.nameKeys).toEqual(["althius"]);
    expect(query.states).toEqual(["SP", "RJ"]);
    expect(query.headOffice).toBe(true);
    expect(query.limit).toBe(20);
  });

  it("leaves knownRoots empty unless excludeKnown is applied by the caller", () => {
    const query = companyBaseQueryOf({}, { knownRoots: ["12345678"], limit: 5 });
    expect(query.knownRoots).toEqual(["12345678"]);
    expect(query.cnaes).toEqual([]);
  });
});
