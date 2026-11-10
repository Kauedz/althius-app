import { describe, expect, it } from "vitest";
import { parseAccountsCsv } from "./csv-import";

describe("parseAccountsCsv", () => {
  it("reads comma and semicolon files", () => {
    const comma = parseAccountsCsv("Company,Website,Segment\nAcme,acme.example,Logistics\n");
    expect(comma.rows).toEqual([{ name: "Acme", domain: "acme.example", segment: "Logistics" }]);
    const semicolon = parseAccountsCsv("Empresa;Site;Segmento\nAcme;acme.example;Logística\n");
    expect(semicolon.rows).toEqual([
      { name: "Acme", domain: "acme.example", segment: "Logística" },
    ]);
  });

  it("recognizes the headers without accents or case", () => {
    const result = parseAccountsCsv("NOME,DOMÍNIO,aderência\nAcme,acme.example,fit\n");
    expect(result.problems).toEqual([]);
    expect(result.rows).toEqual([{ name: "Acme", domain: "acme.example", fit: "fit" }]);
  });

  it("maps the fit values people write", () => {
    const result = parseAccountsCsv("name,fit\nA,Fit\nB,Não fit\nC,not_fit\nD,whatever\nE,\n");
    expect(result.rows.map((row) => row.fit)).toEqual([
      "fit",
      "not_fit",
      "not_fit",
      undefined,
      undefined,
    ]);
  });

  it("handles quoted fields with commas, quotes and line breaks", () => {
    const result = parseAccountsCsv('Company,Segment\n"Acme, ""The"" Co","Line\nbreak"\n');
    expect(result.rows).toEqual([{ name: 'Acme, "The" Co', segment: "Line\nbreak" }]);
  });

  it("ignores a byte order mark, blank lines and Windows line endings", () => {
    const result = parseAccountsCsv("﻿Company\r\nAcme\r\n\r\nBeta\r\n");
    expect(result.rows.map((row) => row.name)).toEqual(["Acme", "Beta"]);
  });

  it("reports a missing name column", () => {
    const result = parseAccountsCsv("Website,Segment\nacme.example,Logistics\n");
    expect(result.rows).toEqual([]);
    expect(result.problems).toEqual(["missing-name-column"]);
  });

  it("rejects a file over 1000 rows before it is sent", () => {
    const lines = ["Company", ...Array.from({ length: 1001 }, (_, index) => `Co ${index}`)];
    const result = parseAccountsCsv(lines.join("\n"));
    expect(result.rows).toEqual([]);
    expect(result.problems).toEqual(["too-many-rows"]);
  });

  it("reports an empty file", () => {
    expect(parseAccountsCsv("").problems).toEqual(["empty-file"]);
  });

  it("reads the people under each company and the file an export made", () => {
    const { rows, problems } = parseAccountsCsv(
      [
        "Company,Website,Segment,Fit,Hot signals,Last signal,Contact,Role,Email,Phone,LinkedIn",
        "Acme,acme.example,,fit,0,,Maria,Compras,maria@acme.example,'+55 11 9,linkedin.com/in/maria",
        "Acme,acme.example,,fit,0,,João,,,,",
        "Beta,,,,0,,,,,,",
      ].join("\r\n"),
    );
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      {
        name: "Acme",
        domain: "acme.example",
        fit: "fit",
        contactName: "Maria",
        contactRole: "Compras",
        contactEmail: "maria@acme.example",
        contactPhone: "+55 11 9",
        contactLinkedin: "linkedin.com/in/maria",
      },
      { name: "Acme", domain: "acme.example", fit: "fit", contactName: "João" },
      { name: "Beta" },
    ]);
  });

  it("reads the people columns in Portuguese", () => {
    const { rows } = parseAccountsCsv(
      "Empresa;Contato;Cargo;E-mail;Telefone\nAcme;Maria;Compras;m@a.test;11 9",
    );
    expect(rows).toEqual([
      {
        name: "Acme",
        contactName: "Maria",
        contactRole: "Compras",
        contactEmail: "m@a.test",
        contactPhone: "11 9",
      },
    ]);
  });
});
