import { describe, expect, it } from "vitest";
import cities from "./br-cities.json";
import { BR_DISTRICTS, districtSuggestions } from "./br-districts";

describe("neighborhood suggestions", () => {
  it("suggests the neighborhoods of the chosen city, tolerant to accents and case", () => {
    const names = districtSuggestions("SP", ["São Paulo"]);
    expect(names).toContain("Moema");
    expect(names).toContain("Vila Madalena");
    expect(districtSuggestions("SP", ["sao paulo"])).toEqual(names);
    expect(districtSuggestions("SP", ["SÃO PAULO"])).toEqual(names);
  });

  it("joins the neighborhoods of several chosen cities, without repeats and in order", () => {
    const names = districtSuggestions("SP", ["Campinas", "Jundiaí"]);
    expect(names).toContain("Cambuí");
    expect(names).toContain("Vila Arens");
    // Both cities have a downtown: it is suggested once.
    expect(names.filter((name) => name === "Centro")).toHaveLength(1);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "pt-BR")));
  });

  it("suggests nothing without a city, for a city with no list, or for the same name in another state", () => {
    expect(districtSuggestions("SP", [])).toEqual([]);
    expect(districtSuggestions("SP", ["Itu"])).toEqual([]);
    expect(districtSuggestions("RJ", ["Campinas"])).toEqual([]);
  });

  it("names only cities the city list knows, so a chosen city always finds its neighborhoods", () => {
    const known = cities as Record<string, string[]>;
    const missing = Object.keys(BR_DISTRICTS).filter((key) => {
      const [state = "", city = ""] = key.split("|");
      return !(known[state] ?? []).includes(city);
    });
    expect(missing).toEqual([]);
  });

  it("has no empty or repeated neighborhood inside a city", () => {
    for (const [key, names] of Object.entries(BR_DISTRICTS)) {
      expect(new Set(names).size, key).toBe(names.length);
      for (const name of names) expect(name.trim(), key).not.toBe("");
    }
  });
});
