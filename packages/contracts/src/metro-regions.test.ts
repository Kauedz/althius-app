import { describe, expect, it } from "vitest";
import { METRO_REGIONS, metroRegionOf } from "./metro-regions.js";

describe("metropolitan regions", () => {
  it("finds the region of a core city, written either way", () => {
    expect(metroRegionOf("São Paulo - SP")?.name).toBe("Grande São Paulo");
    expect(metroRegionOf("sao paulo", "SP")?.name).toBe("Grande São Paulo");
    expect(metroRegionOf("Curitiba", "PR")?.neighbors).toContain("São José dos Pinhais - PR");
  });

  it("has none for a city that is not a core, or of another state", () => {
    expect(metroRegionOf("Guarulhos - SP")).toBeUndefined();
    expect(metroRegionOf("São Paulo", "RJ")).toBeUndefined();
    expect(metroRegionOf(undefined)).toBeUndefined();
  });

  it("names every neighbor with its state, never the core again", () => {
    for (const region of METRO_REGIONS) {
      for (const city of region.neighbors) {
        expect(city).toMatch(/ - [A-Z]{2}$/);
        expect(city).not.toBe(region.core);
      }
    }
  });
});
