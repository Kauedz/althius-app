import { describe, expect, it } from "vitest";
import {
  cnpjFromPgfn,
  foldersOf,
  parsePgfnAmount,
  periodOfFolder,
  pgfnRowOf,
} from "./pgfn-import.js";

describe("PGFN open data", () => {
  it("reads the quarterly folders and names the period", () => {
    const listing =
      '<a href="2026_trimestre_02/">2026_trimestre_02/</a>' +
      '<a href="2026_trimestre_03/">2026_trimestre_03/</a>' +
      '<a href="2025_trimestre_04/">2025_trimestre_04/</a>';
    expect(foldersOf(listing)).toEqual([
      "2025_trimestre_04",
      "2026_trimestre_02",
      "2026_trimestre_03",
    ]);
    expect(periodOfFolder("2026_trimestre_03")).toBe("2026-T3");
  });

  it("keeps a CNPJ and drops a CPF", () => {
    expect(cnpjFromPgfn("14.294.326/0001-83")).toBe("14294326000183");
    expect(cnpjFromPgfn("123.456.789-00")).toBeNull();
    expect(cnpjFromPgfn("***456789**")).toBeNull();
  });

  it("aggregates an inscription of a pessoa jurídica", () => {
    const header = ["CPF_CNPJ", "TIPO_PESSOA", "NOME_DEVEDOR", "VALOR_CONSOLIDADO"];
    const row = pgfnRowOf(
      ["14.294.326/0001-83", "Pessoa jurídica", "IMOBILIARIA FORTALEZA LTDA", "52689.29"],
      header,
      "fgts",
      "2026-T3",
    );
    expect(row).toEqual({
      cnpj: "14294326000183",
      root: "14294326",
      fgts: 52689.29,
      previdenciaria: 0,
      naoPrevidenciaria: 0,
      period: "2026-T3",
    });
    expect(
      pgfnRowOf(["123.456.789-00", "Pessoa física", "JOAO", "10.00"], header, "fgts", "2026-T3"),
    ).toBeNull();
  });
});

describe("parsePgfnAmount", () => {
  it("reads a dot decimal and a Brazilian thousands separator", () => {
    expect(parsePgfnAmount("52689.29")).toBe(52689.29);
    expect(parsePgfnAmount("52.689,29")).toBe(52689.29);
    expect(parsePgfnAmount("")).toBe(0);
  });
});

describe("PGFN download", () => {
  it("saves each ZIP before reading it and leaves no temp file", async () => {
    const { zipSync, strToU8 } = await import("fflate");
    const { mkdtemp, readdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { importPgfnDebts } = await import("./pgfn-import.js");
    const csv =
      "CPF_CNPJ;TIPO_PESSOA;NOME_DEVEDOR;VALOR_CONSOLIDADO\n14.294.326/0001-83;Pessoa juridica;ACME;100,50\n";
    const zip = zipSync({ "a.csv": strToU8(csv) });
    const tmpDir = await mkdtemp(join(tmpdir(), "pgfn-test-"));
    const added: unknown[] = [];
    const result = await importPgfnDebts({
      folder: "2026_trimestre_03",
      tmpDir,
      fetcher: (async () => new Response(zip)) as unknown as typeof fetch,
      writes: { truncate: async () => {}, add: async (rows) => added.push(...rows) },
    });
    expect(result.rows).toBe(3);
    expect(added).toHaveLength(3);
    expect(await readdir(tmpDir)).toEqual([]);
  });
});
