import { describe, expect, it } from "vitest";
import {
  CNAE_DIVISION_NAMES,
  CNAE_SUBCLASSES,
  cnaeByCode,
  formatCnae,
  searchCnaes,
} from "./cnae-catalog.js";

describe("the CNAE catalog", () => {
  it("holds every subclass of the Federal Revenue's list, each in a known division", () => {
    expect(CNAE_SUBCLASSES.length).toBe(1332);
    for (const item of CNAE_SUBCLASSES) {
      expect(item.code).toMatch(/^\d{7}$/);
      expect(CNAE_DIVISION_NAMES[item.division]).toBeTruthy();
      expect(item.code.startsWith(item.division)).toBe(true);
    }
  });

  it("writes a code as the Federal Revenue does, and reads it written any way", () => {
    expect(formatCnae("0111301")).toBe("0111-3/01");
    expect(formatCnae("4120")).toBe("4120");
    expect(cnaeByCode("0111-3/01")?.description).toBe("Cultivo de arroz");
    expect(cnaeByCode("01.11-3-01")?.description).toBe("Cultivo de arroz");
    expect(cnaeByCode("9999999")).toBeUndefined();
  });

  it("finds subclasses by words in any order, without accents, or by the start of the code", () => {
    expect(searchCnaes("arroz").map((item) => item.code)).toContain("0111301");
    expect(searchCnaes("edificios construcao").map((item) => item.code)).toContain("4120400");
    expect(searchCnaes("4120").map((item) => item.code)).toEqual(["4120400"]);
    expect(searchCnaes("01.11").every((item) => item.code.startsWith("0111"))).toBe(true);
    expect(searchCnaes("   ")).toEqual([]);
    expect(searchCnaes("cultivo", 5)).toHaveLength(5);
  });
});
