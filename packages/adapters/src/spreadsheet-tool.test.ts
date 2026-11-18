import type { ArtifactStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import {
  CREATE_SPREADSHEET_TOOL_DEFINITION,
  executeCreateSpreadsheetTool,
  neutralizeSpreadsheetText,
  SPREADSHEET_MAX_COLUMNS,
  SPREADSHEET_MAX_ROWS,
} from "./spreadsheet-tool.js";

function fakeDeps() {
  const stored = new Map<string, Uint8Array>();
  let seq = 0;
  const prisma = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        $queryRaw: vi.fn(async () => []),
        artifact: {
          findFirst: vi.fn(async () => null),
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: `art_sheet_${++seq}`,
            ...data,
          })),
        },
      }),
    ),
  } as unknown as PrismaClient;
  const artifacts = {
    put: vi.fn(async ({ bytes }: { bytes: Uint8Array }) => {
      const id = `blob_${++seq}`;
      stored.set(id, bytes);
      return { id };
    }),
    remove: vi.fn(async () => undefined),
  } as unknown as ArtifactStore;
  const publish = vi.fn(async () => undefined);
  return { prisma, artifacts, publish, stored };
}

describe("create_spreadsheet", () => {
  it("neutralizes formula-injection prefixes on plain strings", () => {
    expect(neutralizeSpreadsheetText("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(neutralizeSpreadsheetText("+1+1")).toBe("'+1+1");
    expect(neutralizeSpreadsheetText("-SUM(A1:A2)")).toBe("'-SUM(A1:A2)");
    expect(neutralizeSpreadsheetText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(neutralizeSpreadsheetText("\t=1")).toBe("'\t=1");
    expect(neutralizeSpreadsheetText("Normal company")).toBe("Normal company");
  });

  it("generates a multi-sheet .xlsx with formatting, frozen header, autofilter, and precomputed summary results", async () => {
    const { prisma, artifacts, publish, stored } = fakeDeps();
    const computerGet = vi.fn();

    const result = await executeCreateSpreadsheetTool(
      { prisma, artifacts },
      {
        run: {
          id: "run-sheet-1",
          spaceId: "space-1",
          userId: "user-1",
          threadId: "thread-1",
          botId: "bot-1",
          trigger: "routine",
        },
        groupId: undefined,
        executionId: "exec-sheet-1",
        publish,
        args: {
          name: "pipeline-q4",
          format: "xlsx",
          sheets: [
            {
              name: "Resumo",
              columns: [
                { header: "Empresa", key: "company", type: "text", width: 28 },
                { header: "MRR", key: "mrr", type: "currency_brl" },
                { header: "Contatos", key: "contacts", type: "integer" },
                { header: "Conversão", key: "rate", type: "percent" },
                { header: "Data", key: "date", type: "date" },
              ],
              rows: [
                {
                  company: '=HYPERLINK("https://evil.test","Acme")',
                  mrr: 12500.5,
                  contacts: 3,
                  rate: 0.25,
                  date: "2026-11-18",
                },
                {
                  company: "+Beta Ltda",
                  mrr: 7500,
                  contacts: 5,
                  rate: 0.5,
                  date: "2026-11-19",
                },
              ],
              freezeHeader: true,
              autoFilter: true,
              summaryRows: [
                {
                  label: "Total",
                  ops: { mrr: "sum", contacts: "count", rate: "avg" },
                },
              ],
            },
            {
              name: "Dados:Brutos/2026",
              columns: [{ header: "Nota", key: "note", type: "text" }],
              rows: [{ note: "@mention" }],
            },
          ],
        },
      },
    );

    expect(computerGet).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "file",
        name: "pipeline-q4.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      name: "pipeline-q4.xlsx",
      format: "xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      rows: 3,
      sheets: 2,
    });
    const bytes = stored.get("blob_1");
    expect(bytes).toBeDefined();

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes!.slice().buffer);
    expect(workbook.worksheets.map((ws) => ws.name)).toEqual(["Resumo", "Dados_Brutos_2026"]);

    const summarySheet = workbook.getWorksheet("Resumo")!;
    expect(summarySheet.views).toEqual([expect.objectContaining({ state: "frozen", ySplit: 1 })]);
    expect(summarySheet.autoFilter).toBeDefined();
    expect(summarySheet.getRow(1).getCell(1).font?.bold).toBe(true);

    expect(summarySheet.getRow(2).getCell(1).value).toBe(
      '\'=HYPERLINK("https://evil.test","Acme")',
    );
    expect(summarySheet.getRow(3).getCell(1).value).toBe("'+Beta Ltda");
    expect(summarySheet.getRow(2).getCell(2).numFmt).toBe("R$ #,##0.00");
    expect(summarySheet.getRow(2).getCell(3).numFmt).toBe("#,##0");
    expect(summarySheet.getRow(2).getCell(4).numFmt).toBe("0.0%");
    expect(summarySheet.getRow(2).getCell(5).numFmt).toBe("dd/mm/yyyy");

    const totalRow = summarySheet.getRow(4);
    expect(totalRow.getCell(1).value).toBe("Total");
    expect(totalRow.getCell(2).value).toEqual({ formula: "SUM(B2:B3)", result: 20000.5 });
    expect(totalRow.getCell(3).value).toEqual({ formula: "COUNT(C2:C3)", result: 2 });
    expect(totalRow.getCell(4).value).toEqual({ formula: "AVERAGE(D2:D3)", result: 0.375 });

    const dataSheet = workbook.getWorksheet("Dados_Brutos_2026")!;
    expect(dataSheet.getRow(2).getCell(1).value).toBe("'@mention");
  });

  it("generates formula-neutralized CSV when format is csv", async () => {
    const { prisma, artifacts, publish, stored } = fakeDeps();
    const result = await executeCreateSpreadsheetTool(
      { prisma, artifacts },
      {
        run: {
          id: "run-csv-1",
          spaceId: "space-1",
          userId: "user-1",
          threadId: "thread-1",
          botId: "bot-1",
          trigger: "messaging",
        },
        executionId: "exec-csv-1",
        publish,
        args: {
          name: "contas",
          format: "csv",
          sheets: [
            {
              name: "Contas",
              columns: [
                { header: "Empresa", key: "company" },
                { header: "Valor", key: "value", type: "decimal" },
              ],
              rows: [{ company: '=1+1,"Quoted"', value: 42.5 }],
            },
          ],
        },
      },
    );

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "file", name: "contas.csv", mimeType: "text/csv" }),
    );
    expect(result).toMatchObject({ ok: true, name: "contas.csv", mimeType: "text/csv" });
    const csv = new TextDecoder().decode(stored.get("blob_1")!);
    expect(csv).toContain("Empresa,Valor");
    expect(csv).toContain('"\'=1+1,""Quoted""",42.5');
  });

  it("rejects workbooks exceeding row or column limits cleanly", async () => {
    const { prisma, artifacts, publish } = fakeDeps();
    const baseRun = {
      id: "run-lim",
      spaceId: "space-1",
      userId: "user-1",
      threadId: "thread-1",
      botId: "bot-1",
      trigger: "user",
    };

    const tooManyCols = await executeCreateSpreadsheetTool(
      { prisma, artifacts },
      {
        run: baseRun,
        executionId: "exec-cols",
        publish,
        args: {
          name: "wide",
          sheets: [
            {
              name: "Wide",
              columns: Array.from({ length: SPREADSHEET_MAX_COLUMNS + 1 }, (_, i) => ({
                header: `C${i}`,
                key: `c${i}`,
              })),
              rows: [],
            },
          ],
        },
      },
    );
    expect(tooManyCols).toMatchObject({ error: expect.stringContaining("50 columns") });

    const tooManyRows = await executeCreateSpreadsheetTool(
      { prisma, artifacts },
      {
        run: baseRun,
        executionId: "exec-rows",
        publish,
        args: {
          name: "tall",
          sheets: [
            {
              name: "Tall",
              columns: [{ header: "A", key: "a" }],
              rows: Array.from({ length: SPREADSHEET_MAX_ROWS + 1 }, () => ({ a: 1 })),
            },
          ],
        },
      },
    );
    expect(tooManyRows).toMatchObject({ error: expect.stringContaining("5000 rows") });
    expect(CREATE_SPREADSHEET_TOOL_DEFINITION.name).toBe("create_spreadsheet");
  });
});
