import { describe, expect, it } from "vitest";
import { categoryDelay, edgeDelay, INTRO_MS, leafDelay } from "./graph-motion";

describe("graph entrance", () => {
  it("goes from the company outward: categories in turn, their items right behind", () => {
    expect(categoryDelay(1)).toBeGreaterThan(categoryDelay(0));
    expect(leafDelay(0, { index: 0 })).toBeGreaterThan(categoryDelay(0));
    expect(leafDelay(0, { index: 3 })).toBeGreaterThan(leafDelay(0, { index: 2 }));
    expect(leafDelay(2, { index: 0 })).toBeGreaterThan(leafDelay(1, { index: 0 }));
  });

  it("is over in about a second however long the list is, and before the intro ends", () => {
    const last = leafDelay(6, { index: 5000 });
    expect(last).toBeLessThanOrEqual(900);
    expect(last + 300).toBeLessThan(INTRO_MS);
  });

  it("starts drawing a connector before its node arrives, never before the start", () => {
    expect(edgeDelay(400)).toBeLessThan(400);
    expect(edgeDelay(10)).toBe(0);
  });
});
