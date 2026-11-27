import { describe, expect, it } from "vitest";
import type { CnpjBaseQuery } from "./cnpj-base.js";
import { mapCountColumn } from "./descoberta-base.js";

const base: CnpjBaseQuery = {
  cnaes: [],
  anyCnae: true,
  cityKeys: [],
  cityPlaces: [],
  excludeCityKeys: [],
  districtKeys: [],
  excludeDistrictKeys: [],
  sizes: [],
  headOffice: true,
  legalNatureKind: "privada",
  situations: ["02"],
  knownRoots: [],
  limit: 500,
};

const text = (sql: { sql: string } | null) => sql?.sql ?? null;

describe("map counts", () => {
  it("reads the precomputed column for the default filters", () => {
    expect(text(mapCountColumn(base))).toBe('m."nHqPriv"');
    expect(text(mapCountColumn({ ...base, headOffice: undefined }))).toBe('m."nPriv"');
    expect(text(mapCountColumn({ ...base, legalNatureKind: undefined }))).toBe('m."nHq"');
    expect(text(mapCountColumn({ ...base, headOffice: false }))).toBe('(m."nPriv" - m."nHqPriv")');
    expect(text(mapCountColumn({ ...base, states: ["SP"] }))).toBe('m."nHqPriv"');
  });

  it("leaves any other filter to the live registry", () => {
    expect(mapCountColumn({ ...base, cnaes: ["5611201"] })).toBeNull();
    expect(mapCountColumn({ ...base, sizes: ["me"] })).toBeNull();
    expect(mapCountColumn({ ...base, hasPhone: true })).toBeNull();
    expect(mapCountColumn({ ...base, legalNatureKind: "publica" })).toBeNull();
  });
});
