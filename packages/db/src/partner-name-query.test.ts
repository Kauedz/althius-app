import { describe, expect, it } from "vitest";
import { partnerNameTsQuery } from "./descoberta-base.js";

describe("partner name search", () => {
  it("needs every word, folds accents and lets the last word be partial", () => {
    expect(partnerNameTsQuery("  João  Silva")).toBe("joao & silva:*");
    expect(partnerNameTsQuery("MARIA")).toBe("maria:*");
    expect(partnerNameTsQuery("o'neil & co")).toBe("o & neil & co:*");
    expect(partnerNameTsQuery("  ")).toBeNull();
    expect(partnerNameTsQuery(undefined)).toBeNull();
  });
});
