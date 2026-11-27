import { describe, expect, it } from "vitest";
import { sumPgfnDeltasByCnpj } from "./company-base.js";

describe("PGFN batch", () => {
  it("sums a CNPJ's inscriptions into one row so ON CONFLICT touches it once", () => {
    const rows = sumPgfnDeltasByCnpj([
      {
        cnpj: "12345678000195",
        root: "12345678",
        fgts: 0,
        previdenciaria: 10,
        naoPrevidenciaria: 0,
        period: "2026-3",
      },
      {
        cnpj: "12345678000195",
        root: "12345678",
        fgts: 0,
        previdenciaria: 5,
        naoPrevidenciaria: 2,
        period: "2026-3",
      },
      {
        cnpj: "98765432000188",
        root: "98765432",
        fgts: 1,
        previdenciaria: 0,
        naoPrevidenciaria: 0,
        period: "2026-3",
      },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      cnpj: "12345678000195",
      previdenciaria: 15,
      naoPrevidenciaria: 2,
    });
  });
});
