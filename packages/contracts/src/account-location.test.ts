import { describe, expect, it } from "vitest";
import type { AccountLocation } from "./account-location.js";
import {
  AccountLocationSchema,
  formatPostalCode,
  hasMappableLocation,
  locationFromRegistry,
  locationLines,
  locationQuery,
  mapUrl,
  mergeLocation,
  normalizePostalCode,
} from "./account-location.js";

const full: AccountLocation = AccountLocationSchema.parse({
  street: "Avenida Paulista",
  number: "1000",
  complement: "Sala 12",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
  postalCode: "01310100",
  source: "manual",
});

describe("postal codes", () => {
  it("keeps eight digits from however the CEP was typed", () => {
    expect(normalizePostalCode("01310-100")).toBe("01310100");
    expect(normalizePostalCode(" 01.310-100 ")).toBe("01310100");
  });

  it("is not a CEP when it is not eight digits", () => {
    expect(normalizePostalCode("1310-100")).toBeNull();
    expect(normalizePostalCode("")).toBeNull();
    expect(normalizePostalCode(undefined)).toBeNull();
  });

  it("writes the CEP with its hyphen", () => {
    expect(formatPostalCode("01310100")).toBe("01310-100");
  });
});

describe("the address as text", () => {
  it("reads as the lines a person would write", () => {
    expect(locationLines(full)).toEqual([
      "Avenida Paulista, 1000 · Sala 12",
      "Bela Vista",
      "São Paulo - SP",
      "01310-100",
      "BR",
    ]);
  });

  it("leaves out what is missing", () => {
    expect(locationLines(AccountLocationSchema.parse({ city: "Recife", state: "PE" }))).toEqual([
      "Recife - PE",
      "BR",
    ]);
  });

  it("is one line for a map to search", () => {
    expect(locationQuery(full)).toBe(
      "Avenida Paulista 1000, Bela Vista, São Paulo, SP, 01310-100, BR",
    );
  });
});

describe("opening the place in a map app", () => {
  it("searches the address in Google Maps, Apple Maps and Waze", () => {
    const query = encodeURIComponent(locationQuery(full));
    expect(mapUrl(full, "google")).toBe(`https://www.google.com/maps/search/?api=1&query=${query}`);
    expect(mapUrl(full, "apple")).toBe(`https://maps.apple.com/?q=${query}`);
    expect(mapUrl(full, "waze")).toBe(`https://waze.com/ul?q=${query}&navigate=yes`);
  });

  it("uses the point only when there is no address text at all", () => {
    const point = AccountLocationSchema.parse({ latitude: -23.5, longitude: -46.6 });
    expect(mapUrl(point, "google")).toContain("query=-23.5,-46.6");
    expect(mapUrl(point, "waze")).toBe("https://waze.com/ul?ll=-23.5,-46.6&navigate=yes");
    expect(mapUrl({ ...full, latitude: -1, longitude: -2 }, "google")).not.toContain("-1,-2");
  });

  it("knows whether there is anything to point at", () => {
    expect(hasMappableLocation(null)).toBe(false);
    expect(hasMappableLocation(AccountLocationSchema.parse({ state: "SP" }))).toBe(false);
    expect(hasMappableLocation(AccountLocationSchema.parse({ city: "Recife" }))).toBe(true);
    expect(hasMappableLocation(AccountLocationSchema.parse({ postalCode: "01310100" }))).toBe(true);
  });
});

describe("a lookup never overwrites what a person typed", () => {
  it("fills only the empty parts", () => {
    const typed = AccountLocationSchema.parse({ street: "Rua A", source: "manual" });
    const merged = mergeLocation(typed, { street: "Rua B", city: "Recife", source: "postal_code" });
    expect(merged).toMatchObject({ street: "Rua A", city: "Recife", source: "manual" });
  });

  it("takes the whole lookup when there was no address", () => {
    expect(mergeLocation(null, { city: "Recife", source: "registry" })).toMatchObject({
      city: "Recife",
      country: "BR",
      source: "registry",
    });
  });

  it("ignores empty values in the lookup", () => {
    expect(mergeLocation(full, { street: "", complement: undefined })).toEqual(full);
  });
});

describe("the address in the company registry", () => {
  it("becomes a location with the registry as its source and the CEP as digits", () => {
    expect(
      locationFromRegistry({
        legalName: "ACME LTDA",
        status: "ATIVA",
        street: "AV PAULISTA",
        number: "1000",
        district: "BELA VISTA",
        city: "SAO PAULO",
        state: "SP",
        postalCode: "01310-100",
      }),
    ).toEqual({
      street: "AV PAULISTA",
      number: "1000",
      district: "BELA VISTA",
      city: "SAO PAULO",
      state: "SP",
      postalCode: "01310100",
      country: "BR",
      source: "registry",
    });
  });

  it("is nothing when the registry holds no address", () => {
    expect(locationFromRegistry({ legalName: "ACME LTDA", status: "ATIVA" })).toBeNull();
  });
});
