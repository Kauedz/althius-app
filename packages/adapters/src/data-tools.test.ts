import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DuckDbDataEngine } from "./data-engine-duckdb.js";
import { FakeDataEngine } from "./data-engine-fake.js";
import { executeDataTool } from "./data-tools.js";
import { selectBuiltinToolsForRun } from "./run-tool-selection.js";

const tempRoots: string[] = [];

function makeWorkspace(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "althius-data-tools-"));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

describe("data-tools (F4)", () => {
  it("hides all data_* tools when DATA_TOOLS_ENABLED is off and exposes them when on", () => {
    const base = {
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
    };
    const offNames = selectBuiltinToolsForRun({ ...base, dataToolsEnabled: false }).map(
      (t) => t.name,
    );
    for (const name of ["data_load", "data_describe", "data_sql", "data_show", "data_export"]) {
      expect(offNames).not.toContain(name);
    }

    const onNames = selectBuiltinToolsForRun({ ...base, dataToolsEnabled: true }).map(
      (t) => t.name,
    );
    for (const name of ["data_load", "data_describe", "data_sql", "data_show", "data_export"]) {
      expect(onNames).toContain(name);
    }
  });

  it("completes load -> describe -> sql -> show -> export with pt-BR accents/decimals, XLSX, truncation, space isolation, and cancellation", async () => {
    const rootA = makeWorkspace();
    const rootB = makeWorkspace();
    const engine = new FakeDataEngine();

    // CSV with UTF-8 BOM, semicolon separator, Portuguese accents, and pt-BR decimal comma
    const csvContent =
      "\uFEFFEmpresa;Receita;Cidade\nAçaí Tech;1.250,50;São Paulo\nCafé B2B;500,00;Curitiba\n";
    writeFileSync(path.join(rootA, "leads.csv"), csvContent, "utf8");

    // XLSX fixture
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Planilha");
    ws.addRow(["Setor", "Valor"]);
    ws.addRow(["Saúde", 300]);
    ws.addRow(["Educação", 150]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    writeFileSync(path.join(rootA, "meta.xlsx"), xlsxBuf);

    // Big CSV to verify truncation marker
    const bigRows = ["id,label", ...Array.from({ length: 650 }, (_, i) => `${i},row_${i}`)];
    writeFileSync(path.join(rootA, "big.csv"), bigRows.join("\n"), "utf8");

    const runA = { id: "r1", spaceId: "space-a", userId: "u1", threadId: "t1", botId: "b1" };
    const runB = { id: "r2", spaceId: "space-b", userId: "u2", threadId: "t2", botId: "b1" };
    const deps = { dataEngine: engine } as never;
    const publish = vi.fn(async () => undefined);

    // 1. Load CSV (with pt-BR accents & numbers)
    const loadedCsv = await executeDataTool(deps, {
      name: "data_load",
      run: runA,
      executionId: "ex-1",
      args: { source: "leads.csv", name: "leads" },
      botRoot: rootA,
      publish,
    });
    expect((loadedCsv.tables as Array<{ name: string; rowCount: number }>)[0]).toMatchObject({
      name: "leads",
      rowCount: 2,
    });

    // Load XLSX
    const loadedXlsx = await executeDataTool(deps, {
      name: "data_load",
      run: runA,
      executionId: "ex-2",
      args: { source: "meta.xlsx", name: "meta" },
      botRoot: rootA,
      publish,
    });
    expect((loadedXlsx.tables as Array<{ name: string; rowCount: number }>)[0]).toMatchObject({
      name: "meta",
      rowCount: 2,
    });

    // 2. Describe
    const desc = await executeDataTool(deps, {
      name: "data_describe",
      run: runA,
      executionId: "ex-3",
      args: { target: "leads" },
      botRoot: rootA,
      publish,
    });
    expect((desc.target as { columns: Array<{ name: string; type: string }> }).columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Receita", type: "DOUBLE" }),
        expect.objectContaining({ name: "Empresa", type: "VARCHAR" }),
      ]),
    );

    // 3. Space isolation: space-b cannot see space-a's tables!
    const otherSpace = await executeDataTool(deps, {
      name: "data_sql",
      run: runB,
      executionId: "ex-iso",
      args: { sql: "SELECT * FROM leads" },
      botRoot: rootB,
      publish,
    });
    expect(otherSpace.code).toBe("table_not_found");

    // 4. Dangerous SQL rejected cleanly
    const refused = await executeDataTool(deps, {
      name: "data_sql",
      run: runA,
      executionId: "ex-sec",
      args: { sql: "COPY leads TO '/tmp/leak.csv'" },
      botRoot: rootA,
      publish,
    });
    expect(refused.code).toBe("write_refused");

    // 5. SQL with truncation
    await executeDataTool(deps, {
      name: "data_load",
      run: runA,
      executionId: "ex-big",
      args: { source: "big.csv", name: "big" },
      botRoot: rootA,
      publish,
    });
    const sqlRes = await executeDataTool(deps, {
      name: "data_sql",
      run: runA,
      executionId: "ex-4",
      args: { sql: "SELECT * FROM big", limit: 20 },
      botRoot: rootA,
      publish,
    });
    expect(sqlRes.truncated).toBe(true);
    expect(sqlRes.rowCount).toBe(650);
    expect((sqlRes.rows as unknown[]).length).toBe(20);

    // 6. Show chart
    const shown = await executeDataTool(deps, {
      name: "data_show",
      run: runA,
      executionId: "ex-5",
      args: {
        title: "Receita por empresa",
        kind: "chart",
        table: "leads",
        chart: { type: "bar", x: "Empresa", y: "Receita", agg: "sum" },
      },
      botRoot: rootA,
      publish,
    });
    expect(shown).toMatchObject({
      ok: true,
      title: "Receita por empresa",
      kind: "chart",
      shownRows: 2,
    });

    // 7. Export
    const exported = await executeDataTool(deps, {
      name: "data_export",
      run: runA,
      executionId: "ex-6",
      args: { target: "leads", path: "out/leads-export.csv" },
      botRoot: rootA,
      publish,
    });
    expect(exported.code).toBeUndefined();

    const exportedDirect = await executeDataTool(deps, {
      name: "data_export",
      run: runA,
      executionId: "ex-7",
      args: { target: "leads", path: "leads-export.csv" },
      botRoot: rootA,
      publish,
    });
    expect(exportedDirect.rows).toBe(2);
    expect(readFileSync(path.join(rootA, "leads-export.csv"), "utf8")).toContain("1250.5");

    // 8. Cancellation signal
    const ac = new AbortController();
    ac.abort();
    const cancelled = await executeDataTool(deps, {
      name: "data_sql",
      run: runA,
      executionId: "ex-cancel",
      args: { sql: "SELECT * FROM leads" },
      botRoot: rootA,
      signal: ac.signal,
      publish,
    });
    expect(cancelled.code).toBe("cancelled");
  });

  it("reports engine_unavailable cleanly from DuckDbDataEngine when @duckdb/node-api is absent (E3)", async () => {
    const duckdb = new DuckDbDataEngine();
    await expect(
      duckdb.sql({ spaceId: "s", botId: "b", botRoot: makeWorkspace() }, "SELECT 1"),
    ).rejects.toMatchObject({ code: "engine_unavailable" });
  });
});
