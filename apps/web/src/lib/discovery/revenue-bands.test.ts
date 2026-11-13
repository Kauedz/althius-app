import { describe, expect, it } from "vitest";
import {
  datesOfYears,
  fitRangeToSimples,
  moveRange,
  placeCeilings,
  rangeOfSizes,
  revenueCeilings,
  simplesAllowed,
  sizesOfRange,
  WHOLE_RANGE,
  yearsOf,
} from "./revenue-bands";

describe("the ceilings of each size", () => {
  it("keeps the micro and small ceilings of the law, and raises the MEI's in steps from 2027", () => {
    expect(revenueCeilings(2026)).toEqual({ mei: 81_000, me: 360_000, epp: 4_800_000 });
    expect(revenueCeilings(2027).mei).toBe(110_000);
    expect(revenueCeilings(2028).mei).toBe(140_000);
    expect(revenueCeilings(2031)).toEqual({ mei: 140_000, me: 360_000, epp: 4_800_000 });
  });

  it("lists the ceilings at each place of the slider, the last with none", () => {
    expect(placeCeilings(revenueCeilings(2026))).toEqual([0, 81_000, 360_000, 4_800_000, null]);
  });
});

describe("the revenue range and the sizes", () => {
  it("holds the sizes between its two ends, and none at all when it is the whole range", () => {
    expect(sizesOfRange([0, 4])).toEqual([]);
    expect(sizesOfRange([0, 1])).toEqual(["mei"]);
    expect(sizesOfRange([1, 3])).toEqual(["me", "epp"]);
    expect(sizesOfRange([2, 4])).toEqual(["epp", "demais"]);
  });

  it("goes back from the sizes to the smallest range that has them all", () => {
    expect(rangeOfSizes([])).toEqual(WHOLE_RANGE);
    expect(rangeOfSizes(["epp"])).toEqual([2, 3]);
    expect(rangeOfSizes(["me", "epp"])).toEqual([1, 3]);
    // Sizes that are not next to each other (an old search) are covered by the range between them.
    expect(rangeOfSizes(["mei", "demais"])).toEqual([0, 4]);
  });
});

describe("what the Simples can be for the sizes", () => {
  it("rules out opting in for the rest alone, and not opting in for the MEI alone", () => {
    expect(simplesAllowed([3, 4])).toEqual({ yes: false, no: true });
    expect(simplesAllowed([0, 1])).toEqual({ yes: true, no: false });
    expect(simplesAllowed([1, 3])).toEqual({ yes: true, no: true });
    expect(simplesAllowed([0, 4])).toEqual({ yes: true, no: true });
  });

  it("holds the range to the choice: opted in leaves the rest out, not opted in leaves the MEI out", () => {
    expect(fitRangeToSimples([0, 4], "yes")).toEqual([0, 3]);
    expect(fitRangeToSimples([0, 4], "no")).toEqual([1, 4]);
    expect(fitRangeToSimples([0, 4], "")).toEqual([0, 4]);
    expect(fitRangeToSimples([2, 4], "yes")).toEqual([2, 3]);
    expect(fitRangeToSimples([0, 2], "no")).toEqual([1, 2]);
  });

  it("keeps the choice when the dragged range still fits it, and holds the range to it", () => {
    expect(moveRange([0, 4], "yes")).toEqual({ range: [0, 3], simples: "yes" });
    expect(moveRange([1, 4], "no")).toEqual({ range: [1, 4], simples: "no" });
    expect(moveRange([1, 3], "")).toEqual({ range: [1, 3], simples: "" });
  });

  it("lets go of the choice when nothing of the range is left for it", () => {
    expect(moveRange([3, 4], "yes")).toEqual({ range: [3, 4], simples: "" });
    expect(moveRange([0, 1], "no")).toEqual({ range: [0, 1], simples: "" });
  });
});

describe("the opening years", () => {
  it("shows an open end at the end of the slider", () => {
    expect(yearsOf("", "", 2026)).toEqual([1970, 2026]);
    expect(yearsOf("2010-01-01", "", 2026)).toEqual([2010, 2026]);
    expect(yearsOf("", "2015-12-31", 2026)).toEqual([1970, 2015]);
  });

  it("keeps the years inside what the slider offers", () => {
    expect(yearsOf("1950-05-01", "2040-01-01", 2026)).toEqual([1970, 2026]);
  });

  it("asks for nothing at an end left where it started", () => {
    expect(datesOfYears([1970, 2026], 2026)).toEqual({ openedFrom: "", openedTo: "" });
    expect(datesOfYears([2010, 2026], 2026)).toEqual({ openedFrom: "2010-01-01", openedTo: "" });
    expect(datesOfYears([2010, 2015], 2026)).toEqual({
      openedFrom: "2010-01-01",
      openedTo: "2015-12-31",
    });
  });
});
