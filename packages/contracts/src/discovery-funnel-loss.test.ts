import { describe, expect, it } from "vitest";
import type { DiscoveryFunnel } from "./discovery.js";
import { biggestFunnelLoss } from "./discovery.js";

function funnel(patch: Partial<DiscoveryFunnel> = {}): DiscoveryFunnel {
  return {
    scraped: 0,
    dateCut: 0,
    placeCut: 0,
    titleOk: 0,
    matched: 0,
    sectorOk: 0,
    shown: 0,
    left: {},
    actors: [],
    ...patch,
  };
}

describe("biggestFunnelLoss", () => {
  it("says the sources listed nothing when nothing was scraped, not that a filter cut", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 0, left: { size: 8, no_site: 2 } }))).toBe(
      "no_postings",
    );
  });

  it("picks the left reason with the highest count", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 12, left: { size: 8, no_site: 2 } }))).toBe("size");
  });

  it("maps the date and place reasons to their funnel steps", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 10, left: { opened: 6, place: 2 } }))).toBe("date");
    expect(biggestFunnelLoss(funnel({ scraped: 10, left: { opened: 1, place: 5 } }))).toBe("place");
    expect(biggestFunnelLoss(funnel({ scraped: 10, left: { posted: 7, place: 2 } }))).toBe("date");
  });

  it("falls back to a generic filter for an unrecognized left reason", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 4, left: { unknown: 3 } }))).toBe("filter");
  });

  it("infers the title cut from what was scraped when nothing is left", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 20, titleOk: 4, sectorOk: 4 }))).toBe("title");
  });

  it("infers the sector, registry and shown cuts from consecutive steps", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 10, titleOk: 10, sectorOk: 3, matched: 3 }))).toBe(
      "sector",
    );
    expect(biggestFunnelLoss(funnel({ scraped: 10, titleOk: 9, sectorOk: 9, matched: 2 }))).toBe(
      "registry",
    );
    expect(biggestFunnelLoss(funnel({ scraped: 10, titleOk: 9, sectorOk: 8, matched: 8 }))).toBe(
      "shown",
    );
  });

  it("uses the date and place counts when the left reasons are empty", () => {
    const steps = { scraped: 10, titleOk: 9, sectorOk: 9, matched: 9, shown: 9 };
    expect(biggestFunnelLoss(funnel({ ...steps, dateCut: 7 }))).toBe("date");
    expect(biggestFunnelLoss(funnel({ ...steps, placeCut: 7 }))).toBe("place");
  });

  it("has a fallback when every step is even", () => {
    expect(biggestFunnelLoss(funnel({ scraped: 0 }))).toBe("no_postings");
    expect(
      biggestFunnelLoss(funnel({ scraped: 3, titleOk: 3, sectorOk: 3, matched: 3, shown: 3 })),
    ).toBe("filter");
  });
});
