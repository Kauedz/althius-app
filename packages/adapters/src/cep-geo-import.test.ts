import { describe, expect, it } from "vitest";
import { cepGeoRowOf } from "./cep-geo-import.js";

const HEADER = [
  "cep",
  "logradouro",
  "localidade",
  "id_municipio",
  "nome_municipio",
  "sigla_uf",
  "lat",
  "lon",
];

describe("cepGeoRowOf", () => {
  it("reads a CEPS-Brasil line and pads a short CEP", () => {
    const row = cepGeoRowOf(
      ["01310-100", "Rua Exemplo", "Centro", "3509502", "Campinas", "SP", "-22.905", "-47.061"],
      HEADER,
    );
    expect(row).toMatchObject({
      cep: "01310100",
      lat: -22.905,
      lng: -47.061,
      city: "Campinas",
      state: "SP",
    });
  });

  it("drops a line with no coordinates or a point outside Brazil", () => {
    expect(cepGeoRowOf(["01310100", "x", "x", "x", "x", "SP", "", ""], HEADER)).toBeNull();
    expect(cepGeoRowOf(["01310100", "x", "x", "x", "x", "SP", "40", "2"], HEADER)).toBeNull();
  });
});
