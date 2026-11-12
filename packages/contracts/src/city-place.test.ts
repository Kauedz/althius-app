import { describe, expect, it } from "vitest";
import { cityPlaceLabel, splitCityPlace } from "./city-place.js";

describe("a city as the filters name it", () => {
  it("reads the state that goes with it, and a name alone", () => {
    expect(splitCityPlace("São Paulo - SP")).toEqual({ name: "São Paulo", state: "SP" });
    expect(splitCityPlace("Rio de Janeiro/rj")).toEqual({ name: "Rio de Janeiro", state: "RJ" });
    expect(splitCityPlace(" Campinas ")).toEqual({ name: "Campinas" });
    // A name that ends in a short word is not a state.
    expect(splitCityPlace("Ilha de Ré")).toEqual({ name: "Ilha de Ré" });
  });

  it("writes it back the same way", () => {
    expect(splitCityPlace(cityPlaceLabel("Belo Horizonte", "MG"))).toEqual({
      name: "Belo Horizonte",
      state: "MG",
    });
  });
});
