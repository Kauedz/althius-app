import { describe, expect, it } from "vitest";
import { legalNatureOfRow, partnerOfRow } from "./cnpj-base.js";

describe("natureza jurídica and sócios", () => {
  it("reads the nature from the Empresas file", () => {
    expect(
      legalNatureOfRow(["12345678", "EMPRESA EXEMPLO LTDA", "2062", "49", "10000,00", "01"]),
    ).toEqual({ root: "12345678", code: "2062" });
    expect(legalNatureOfRow(["12345678", "X", "", "49", "0", "01"])).toBeNull();
  });

  it("marks a foreign partner by kind 3 or a country code", () => {
    const local = partnerOfRow([
      "12345678",
      "1",
      "MARIA SILVA",
      "00011122233",
      "49",
      "20200115",
      "",
      "",
      "",
      "",
    ]);
    expect(local).toMatchObject({
      root: "12345678",
      kind: "1",
      name: "MARIA SILVA",
      foreign: false,
      qualification: "49",
      enteredAt: "2020-01-15",
    });
    const foreign = partnerOfRow([
      "12345678",
      "3",
      "JOHN DOE",
      "",
      "22",
      "20180501",
      "249",
      "",
      "",
      "",
    ]);
    expect(foreign).toMatchObject({ name: "JOHN DOE", foreign: true, country: "249", kind: "3" });
  });
});
