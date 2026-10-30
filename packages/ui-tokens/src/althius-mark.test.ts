import { describe, expect, it } from "vitest";
import { ALTHIUS_MARK } from "./index.js";

function extent(path: string) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [, command, first, second] of path.matchAll(
    /([MLH])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g,
  )) {
    xs.push(Number(first));
    if (command !== "H") ys.push(Number(second));
  }
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

// Manual v2.0 grid, in units of the stem width x.
describe("Althius mark geometry", () => {
  it("is 6x high and 5.1x wide", () => {
    const { width, height } = extent(ALTHIUS_MARK.symbol);
    expect(height).toBe(6);
    expect(width).toBeCloseTo(5.1, 10);
    expect(ALTHIUS_MARK.height).toBe(6);
    expect(ALTHIUS_MARK.symbolWidth).toBe(5.1);
  });

  it("puts a 1.5x dot 0.3x past the symbol", () => {
    const { cx, r } = ALTHIUS_MARK.dot;
    expect(r * 2).toBe(1.5);
    expect(cx - r - ALTHIUS_MARK.symbolWidth).toBeCloseTo(0.3, 10);
    expect(cx + r).toBeCloseTo(ALTHIUS_MARK.width, 10);
  });
});
