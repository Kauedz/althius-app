import { describe, expect, it } from "vitest";
import { decodeSearchCursor, encodeSearchCursor } from "./descoberta-base.js";

describe("search cursor", () => {
  it("round-trips an opened date and a CNPJ", () => {
    const token = encodeSearchCursor("2020-01-15", "12345678000195");
    expect(decodeSearchCursor(token)).toEqual({ openedAt: "2020-01-15", cnpj: "12345678000195" });
  });

  it("round-trips a missing opened date", () => {
    expect(decodeSearchCursor(encodeSearchCursor(null, "99"))).toEqual({ openedAt: null, cnpj: "99" });
  });

  it("rejects a broken token", () => {
    expect(decodeSearchCursor("not-a-cursor")).toBeNull();
  });
});
