import { describe, expect, it } from "vitest";
import {
  employeeBandOf,
  employeeBandOverlaps,
  legalNatureKindOf,
  simplesAnnexOf,
} from "./company-estimates.js";

describe("employeeBandOf", () => {
  it("treats MEI as one person", () => {
    expect(employeeBandOf("01", true)?.label).toBe("1");
  });

  it("uses wider industry bands", () => {
    expect(employeeBandOf("01", false, "1012101")?.label).toBe("1-19");
    expect(employeeBandOf("01", false, "6920601")?.label).toBe("1-9");
    expect(employeeBandOf("03", false, "1012101")?.label).toBe("20-99");
    expect(employeeBandOf("03", false, "6920601")?.label).toBe("10-49");
  });

  it("keeps an unknown porte", () => {
    expect(employeeBandOf(null, false)).toBeUndefined();
  });
});

describe("employeeBandOverlaps", () => {
  const epp = employeeBandOf("03", false, "6920601");
  it("keeps unknown bands and overlapping ranges", () => {
    expect(employeeBandOverlaps(undefined, 20, 99)).toBe(true);
    expect(employeeBandOverlaps(epp, 20, 99)).toBe(true);
    expect(employeeBandOverlaps(epp, 1, 9)).toBe(false);
    expect(employeeBandOverlaps(epp, 50)).toBe(false);
  });
});

describe("simplesAnnexOf", () => {
  it("maps trade, industry, accounting and cleaning", () => {
    expect(simplesAnnexOf("4711301")).toBe(1);
    expect(simplesAnnexOf("1012101")).toBe(2);
    expect(simplesAnnexOf("6920601")).toBe(5);
    expect(simplesAnnexOf("6911701")).toBe(5);
    expect(simplesAnnexOf("4120400")).toBe(4);
    expect(simplesAnnexOf("8121400")).toBe(4);
    expect(simplesAnnexOf("8111700")).toBe(3);
  });
});

describe("legalNatureKindOf", () => {
  it("groups by the first digit of the Receita code", () => {
    expect(legalNatureKindOf("2062")).toBe("privada");
    expect(legalNatureKindOf("1015")).toBe("publica");
    expect(legalNatureKindOf("3999")).toBe("sem_fins_lucrativos");
    expect(legalNatureKindOf(undefined)).toBeUndefined();
  });
});
