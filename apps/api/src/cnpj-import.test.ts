import { zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { type CnpjImportWrites, importCnpjBase, monthsOf, zipLines } from "./cnpj-import.js";

/** A ZIP archive of one file written in Latin-1, as the Federal Revenue writes them. */
const zipOf = (text: string) =>
  zipSync({ "K3241.K03200Y0.D61011.CSV": new Uint8Array(Buffer.from(text, "latin1")) });

/** The bytes in small pieces, as a download hands them over. */
async function* chunksOf(bytes: Uint8Array, size = 7) {
  for (let index = 0; index < bytes.length; index += size) yield bytes.slice(index, index + size);
}

const quoted = (fields: string[]) => fields.map((field) => `"${field}"`).join(";");

const establishment = (cnpj: string, state: string, status = "02") =>
  quoted([
    cnpj.slice(0, 8),
    cnpj.slice(8, 12),
    cnpj.slice(12),
    "1",
    "ARROZEIRA",
    status,
    "",
    "",
    "",
    "",
    "20150302",
    "0111301",
    "",
    "RUA",
    "A",
    "1",
    "",
    "CENTRO",
    "96010000",
    state,
    "8791",
    "",
    "",
  ]);

describe("reading the Federal Revenue's share", () => {
  it("lists the months it publishes, oldest first", () => {
    const listing =
      "<d:href>/public.php/webdav/</d:href><d:href>/public.php/webdav/2026-10/</d:href>" +
      "<d:href>/public.php/webdav/2026-09/</d:href>";
    expect(monthsOf(listing)).toEqual(["2026-09", "2026-10"]);
  });

  it("reads the lines of a ZIP archive as it downloads, in Latin-1, a piece at a time", async () => {
    const lines: string[] = [];
    for await (const line of zipLines(
      chunksOf(zipOf('"8791";"SÃO JOSÉ"\r\n"0001";"PELOTAS"\r\n')),
    )) {
      lines.push(line);
    }
    expect(lines).toEqual(['"8791";"SÃO JOSÉ"', '"0001";"PELOTAS"']);
  });
});

describe("importing a month", () => {
  function sources(files: Record<string, string>) {
    return vi.fn(async (url: string | URL | Request) => {
      const name = String(url).split("/").at(-1) ?? "";
      const text = files[name] ?? "";
      return new Response(new Blob([zipOf(text)]).stream());
    }) as unknown as typeof fetch;
  }

  function writes() {
    const written = {
      cities: [] as unknown[],
      establishments: [] as { cnpj: string }[],
      companies: [] as unknown[],
      simples: [] as unknown[],
      finished: [] as unknown[],
    };
    const fake: CnpjImportWrites = {
      start: vi.fn(async () => "import-1"),
      finish: vi.fn(async (id, rows) => {
        written.finished.push({ id, rows });
      }),
      cities: vi.fn(async (rows) => written.cities.push(...rows)),
      establishments: vi.fn(async (rows) => written.establishments.push(...rows)),
      companies: vi.fn(async (rows) => written.companies.push(...rows)),
      simples: vi.fn(async (rows) => written.simples.push(...rows)),
    };
    return { written, fake };
  }

  it("writes the cities, the active establishments of the states asked, their companies and Simples", async () => {
    const { written, fake } = writes();
    const fetcher = sources({
      "Municipios.zip": '"8791";"PELOTAS"\n',
      "Estabelecimentos0.zip": [
        establishment("11222333000181", "RS"),
        establishment("44555666000100", "SP"),
        establishment("77888999000100", "RS", "08"),
      ].join("\n"),
      "Empresas0.zip": '"11222333";"ARROZEIRA ALFA LTDA";"2062";"49";"1000,00";"01";""\n',
      "Simples.zip": '"11222333";"S";"20150302";"00000000";"N";"";""\n',
    });
    const result = await importCnpjBase({
      writes: fake,
      fetcher,
      month: "2026-10",
      states: ["rs"],
    });
    expect(result).toEqual({ month: "2026-10", establishments: 1 });
    expect(fake.start).toHaveBeenCalledWith("2026-10", ["RS"]);
    expect(written.cities).toEqual([{ code: "8791", name: "PELOTAS", nameKey: "pelotas" }]);
    expect(written.establishments.map((row) => row.cnpj)).toEqual(["11222333000181"]);
    expect(written.companies).toHaveLength(1);
    expect(written.simples).toEqual([{ root: "11222333", simples: true, mei: false }]);
    expect(written.finished).toEqual([{ id: "import-1", rows: 1 }]);
    // Partners are never downloaded.
    const asked = (fetcher as unknown as { mock: { calls: [string][] } }).mock.calls.map(([url]) =>
      String(url),
    );
    expect(asked.some((url) => url.includes("Socios"))).toBe(false);
    expect(asked[0]).toBe(
      "https://arquivos.receitafederal.gov.br/public.php/webdav/2026-10/Municipios.zip",
    );
  });

  it("stops and says so when a file cannot be downloaded", async () => {
    const { fake } = writes();
    const fetcher = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(importCnpjBase({ writes: fake, fetcher, month: "2026-10" })).rejects.toThrow(
      "The Federal Revenue answered 503 for 2026-10/Municipios.zip.",
    );
    expect(fake.finish).not.toHaveBeenCalled();
  });
});
