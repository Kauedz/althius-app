import { describe, expect, it } from "vitest";
import {
  formatMonthKey,
  keyToMs,
  mondayOf,
  monthGridCells,
  msToKey,
  shiftMonthKey,
  weekOf,
} from "./date-grid";

describe("calendar date-grid", () => {
  it("builds a 42-cell Monday-Sunday grid anchored in UTC", () => {
    const cells = monthGridCells(2027, 1);
    expect(cells).toHaveLength(42);
    // January 1, 2027 is Friday -> grid starts Monday 2026-12-28.
    expect(cells[0]).toEqual({ key: "2026-12-28", day: 28, inMonth: false });
    expect(cells[4]).toEqual({ key: "2027-01-01", day: 1, inMonth: true });
    expect(cells[34]).toEqual({ key: "2027-01-31", day: 31, inMonth: true });
  });

  it("shifts month keys across year boundaries", () => {
    expect(shiftMonthKey("2027-01", -1)).toBe("2026-12");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
    expect(formatMonthKey(2027, 3)).toBe("2027-03");
  });

  it("computes ISO week Mondays and 7-day spans", () => {
    expect(mondayOf("2027-01-10")).toBe("2027-01-04");
    expect(weekOf("2027-01-04")).toHaveLength(7);
    expect(msToKey(keyToMs("2027-01-10"))).toBe("2027-01-10");
  });
});
