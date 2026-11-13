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

  it("downloads a file again when the connection drops, and goes on", async () => {
    const { written, fake } = writes();
    const healthy = sources({
      "Municipios.zip": '"8791";"PELOTAS"\n',
      "Estabelecimentos0.zip": establishment("11222333000181", "RS"),
    });
    let dropped = false;
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("Estabelecimentos0.zip") && !dropped) {
        dropped = true;
        throw Object.assign(new TypeError("terminated"), { cause: { code: "ECONNRESET" } });
      }
      return healthy(url);
    }) as unknown as typeof fetch;
    const log = vi.fn();
    const result = await importCnpjBase({
      writes: fake,
      fetcher,
      month: "2026-10",
      retryAfterMs: 0,
      log,
    });
    expect(result.establishments).toBe(1);
    expect(written.establishments.map((row) => row.cnpj)).toEqual(["11222333000181"]);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("Estabelecimentos0.zip: trying again"),
    );
  });

  it("starts at the file asked for, after an import that stopped, and still finishes", async () => {
    const { written, fake } = writes();
    const fetcher = sources({
      "Estabelecimentos9.zip": establishment("11222333000181", "RS"),
      "Empresas0.zip": '"11222333";"ARROZEIRA ALFA LTDA";"2062";"49";"1000,00";"01";""\n',
    });
    await importCnpjBase({
      writes: fake,
      fetcher,
      month: "2026-10",
      startAt: "Estabelecimentos9.zip",
      retryAfterMs: 0,
    });
    const asked = (fetcher as unknown as { mock: { calls: [string][] } }).mock.calls.map(([url]) =>
      String(url).split("/").at(-1),
    );
    expect(asked[0]).toBe("Estabelecimentos9.zip");
    expect(asked).not.toContain("Municipios.zip");
    expect(asked).not.toContain("Estabelecimentos8.zip");
    expect(asked).toContain("Simples.zip");
    expect(written.companies).toHaveLength(1);
    expect(written.finished).toEqual([{ id: "import-1", rows: 1 }]);
  });

  it("stops and says so when a file cannot be downloaded", async () => {
    const { fake } = writes();
    const fetcher = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(
      importCnpjBase({ writes: fake, fetcher, month: "2026-10", retryAfterMs: 0 }),
    ).rejects.toThrow("The Federal Revenue answered 503 for 2026-10/Municipios.zip.");
    expect(fake.finish).not.toHaveBeenCalled();
  });

  it("removes what the month no longer lists once the import has finished, after recording it", async () => {
    const { fake } = writes();
    const order: string[] = [];
    fake.finish = vi.fn(async () => {
      order.push("finish");
    });
    fake.sweep = vi.fn(async () => {
      order.push("sweep");
      return { establishments: 12, companies: 3 };
    });
    const log = vi.fn();
    const result = await importCnpjBase({
      writes: fake,
      fetcher: sources({ "Estabelecimentos0.zip": establishment("11222333000181", "RS") }),
      month: "2026-10",
      log,
    });
    expect(order).toEqual(["finish", "sweep"]);
    expect(fake.sweep).toHaveBeenCalledWith("import-1");
    expect(result.removed).toEqual({ establishments: 12, companies: 3 });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("removed 12 establishments and 3 companies"),
    );
  });

  it("removes nothing when the sweep declines, saying why", async () => {
    const { fake } = writes();
    fake.sweep = vi.fn(async () => ({ skipped: "it read 1 rows, the previous one 100" }));
    const log = vi.fn();
    const result = await importCnpjBase({
      writes: fake,
      fetcher: sources({ "Estabelecimentos0.zip": establishment("11222333000181", "RS") }),
      month: "2026-10",
      log,
    });
    expect(result.removed).toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("nothing was removed: it read 1 rows"),
    );
  });

  it("removes nothing after an import that started at a later file, which never read the earlier ones", async () => {
    const { fake } = writes();
    fake.sweep = vi.fn(async () => ({ establishments: 1, companies: 1 }));
    await importCnpjBase({
      writes: fake,
      fetcher: sources({ "Estabelecimentos9.zip": establishment("11222333000181", "RS") }),
      month: "2026-10",
      startAt: "Estabelecimentos9.zip",
    });
    expect(fake.sweep).not.toHaveBeenCalled();
  });

  it("removes nothing when the import stops on a file that cannot be downloaded", async () => {
    const { fake } = writes();
    fake.sweep = vi.fn(async () => ({ establishments: 1, companies: 1 }));
    const fetcher = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(importCnpjBase({ writes: fake, fetcher, month: "2026-10" })).rejects.toThrow();
    expect(fake.sweep).not.toHaveBeenCalled();
  });
});
