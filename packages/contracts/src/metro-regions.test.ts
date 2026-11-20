import { describe, expect, it } from "vitest";
import { METRO_REGIONS, metroPlaceOf, metroRegionOf } from "./metro-regions.js";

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

  it("resolves Greater and region names to a city and state", () => {
    expect(metroPlaceOf("Greater Rio de Janeiro")).toEqual({ city: "Rio de Janeiro", state: "RJ" });
    expect(metroPlaceOf("Grande São Paulo")).toEqual({ city: "São Paulo", state: "SP" });
    expect(metroPlaceOf("Greater Natal")).toEqual({ city: "Natal", state: "RN" });
    expect(metroPlaceOf("Região Metropolitana de Natal")).toEqual({ city: "Natal", state: "RN" });
    expect(metroPlaceOf("Baixada Santista")).toEqual({ city: "Santos", state: "SP" });
    expect(metroPlaceOf("Entorno do DF")).toEqual({ city: "Brasília", state: "DF" });
    expect(metroPlaceOf("Lisboa")).toBeUndefined();
    expect(metroPlaceOf(undefined)).toBeUndefined();
  });
});
