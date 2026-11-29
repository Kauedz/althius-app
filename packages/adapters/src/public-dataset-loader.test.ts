import { describe, expect, it } from "vitest";
import { nextGeoAction, nextPublicDatasetAction } from "./public-dataset-loader.js";

const openExtras = {
  id: "cnpj-extras_mwxyu5lt",
  dataset: "cnpj-extras",
  period: "2026-11",
};

describe("nextPublicDatasetAction", () => {
  it("resumes sócios from a stuck extras run without rereading Empresas", () => {
    expect(
      nextPublicDatasetAction({
        natures: 71_068_579,
        partners: 0,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [openExtras],
      }),
    ).toEqual({
      type: "cnpj-extras",
      stage: "partners",
      month: "2026-11",
      importId: openExtras.id,
    });
  });

  it("resumes sócios when natures are loaded even if the open extras row expired", () => {
    expect(
      nextPublicDatasetAction({
        natures: 71_068_579,
        partners: 0,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [],
      }),
    ).toEqual({
      type: "cnpj-extras",
      stage: "partners",
      month: "2026-11",
      importId: undefined,
    });
  });

  it("starts a full extras import only when no natureza jurídica has been stored", () => {
    expect(
      nextPublicDatasetAction({
        natures: 0,
        partners: 0,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [],
      }),
    ).toEqual({
      type: "cnpj-extras",
      stage: "all",
      month: "2026-11",
      importId: undefined,
    });
  });

  it("starts PGFN after extras has finished", () => {
    expect(
      nextPublicDatasetAction({
        natures: 71_068_579,
        partners: 20_000_000,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [],
      }),
    ).toEqual({ type: "pgfn", importId: undefined });
  });

  it("reuses an unfinished PGFN row", () => {
    expect(
      nextPublicDatasetAction({
        natures: 71_068_579,
        partners: 20_000_000,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [{ id: "pgfn_1", dataset: "pgfn", period: "pending" }],
      }),
    ).toEqual({ type: "pgfn", importId: "pgfn_1" });
  });

  it("loads city geo, then CEP centroids, then rests, on its own beside sócios and PGFN", () => {
    expect(nextGeoAction({ geos: 0, ceps: 0, inFlight: [openExtras] })).toEqual({
      type: "city-geo",
      importId: undefined,
    });
    expect(nextGeoAction({ geos: 5570, ceps: 0, inFlight: [] })).toEqual({
      type: "cep-geo",
      importId: undefined,
    });
    expect(nextGeoAction({ geos: 5570, ceps: 100, inFlight: [] })).toEqual({ type: "idle" });
    // The sócios/PGFN chain no longer waits on or returns geo steps.
    expect(
      nextPublicDatasetAction({
        natures: 1,
        partners: 1,
        debts: 1,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [],
      }),
    ).toEqual({ type: "idle" });
  });

  it("lets PGFN go first while sócios are cooling down after a failure", () => {
    expect(
      nextPublicDatasetAction({
        natures: 1,
        partners: 1,
        debts: 0,
        geos: 0,
        ceps: 0,
        lastMonth: "2026-11",
        inFlight: [openExtras],
        skipExtras: true,
      }),
    ).toEqual({ type: "pgfn", importId: undefined });
  });
});

describe("partners without CPF and age band", () => {
  const base = {
    natures: 71_068_579,
    partners: 25_000_000,
    geos: 5_570,
    ceps: 900_000,
    lastMonth: "2026-11",
  };
  it("reloads sócios once PGFN is in", () => {
    expect(
      nextPublicDatasetAction({ ...base, debts: 0, inFlight: [], partnersStale: true }).type,
    ).toBe("pgfn");
    expect(
      nextPublicDatasetAction({ ...base, debts: 1_000, inFlight: [], partnersStale: true }),
    ).toEqual({
      type: "cnpj-extras",
      stage: "partners",
      month: "2026-11",
    });
    expect(nextPublicDatasetAction({ ...base, debts: 1_000, inFlight: [] })).toEqual({
      type: "idle",
    });
  });
});

describe("an unfinished PGFN import", () => {
  it("loads PGFN again even though part of the debts is in", () => {
    expect(
      nextPublicDatasetAction({
        natures: 1,
        partners: 1,
        debts: 1,
        geos: 5_570,
        ceps: 1,
        lastMonth: "2026-11",
        inFlight: [{ id: "pgfn_1", dataset: "pgfn", period: "pending" }],
        partnersStale: true,
      }),
    ).toEqual({ type: "pgfn", importId: "pgfn_1" });
  });
});

describe("monthly partners and legal-natures refresh", () => {
  const loaded = {
    natures: 1,
    partners: 1,
    debts: 1,
    geos: 5_570,
    ceps: 1,
    lastMonth: "2026-12",
    lastExtrasMonth: "2026-11",
    inFlight: [],
  };

  it("waits until the Brazil overnight window before starting a monthly reload", () => {
    expect(nextPublicDatasetAction({ ...loaded, inOvernightWindow: false })).toEqual({
      type: "idle",
    });
  });

  it("reloads legal natures and partners when a newer Receita month finishes and it is overnight", () => {
    expect(nextPublicDatasetAction({ ...loaded, inOvernightWindow: true })).toEqual({
      type: "cnpj-extras",
      stage: "all",
      month: "2026-12",
    });
  });

  it("stays idle when extras already match the latest Receita month", () => {
    expect(
      nextPublicDatasetAction({ ...loaded, lastExtrasMonth: "2026-12", inOvernightWindow: true }),
    ).toEqual({ type: "idle" });
  });
});
