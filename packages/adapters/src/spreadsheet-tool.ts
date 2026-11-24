import type { ConnectorTool } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { ATTACHMENT_MAX_BYTES } from "@althius/contracts";
import { neutralizeFormulaCell, parseCsvRecords } from "@althius/core";
import * as z from "zod";
import type { ExecutorDeps } from "./executor-deps.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";

export const SPREADSHEET_MAX_SHEETS = 10;
export const SPREADSHEET_MAX_ROWS = 5_000;
export const SPREADSHEET_MAX_COLUMNS = 50;
export const SPREADSHEET_MAX_BYTES = 10 * 1024 * 1024;
export const SPREADSHEET_PREVIEW_MAX_ROWS = 200;
export const SPREADSHEET_PREVIEW_MAX_COLUMNS = 50;
const SPREADSHEET_WRITE_TIMEOUT_MS = 15_000;

export type SpreadsheetPreview = {
  sheets: string[];
  activeSheet: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
};

const ColumnTypeSchema = z.enum(["text", "currency_brl", "integer", "decimal", "percent", "date"]);
type ColumnType = z.infer<typeof ColumnTypeSchema>;

const SummaryOpSchema = z.enum(["sum", "avg", "count"]);
type SummaryOp = z.infer<typeof SummaryOpSchema>;

const ColumnSchema = z.object({
  header: z.string().min(1).max(120),
  key: z.string().min(1).max(80),
  type: ColumnTypeSchema.optional(),
  width: z.number().min(6).max(80).optional(),
});

const SummaryRowSchema = z.object({
  label: z.string().max(80).optional(),
  ops: z.record(z.string(), SummaryOpSchema),
});

const SheetSchema = z.object({
  name: z.string().min(1).max(64),
  columns: z.array(ColumnSchema).min(1),
  rows: z.array(z.record(z.string(), z.unknown())),
  freezeHeader: z.boolean().optional(),
  autoFilter: z.boolean().optional(),
  summaryRows: z.array(SummaryRowSchema).max(5).optional(),
});

const CreateSpreadsheetArgsSchema = z.object({
  name: z.string().min(1).max(180),
  format: z.enum(["xlsx", "csv"]).optional(),
  description: z.string().max(280).optional(),
  sheets: z.array(SheetSchema).min(1).max(SPREADSHEET_MAX_SHEETS),
});

export type CreateSpreadsheetInput = z.infer<typeof CreateSpreadsheetArgsSchema>;

export const CREATE_SPREADSHEET_TOOL_DEFINITION: ConnectorTool = {
  name: "create_spreadsheet",
  description:
    "Create a formatted Excel (.xlsx) or CSV (.csv) spreadsheet on the server without starting a computer, and attach it directly to the chat. Supports multiple tabs, typed columns (currency_brl, integer, decimal, percent, date, text), frozen header row, auto-filter, column widths, and structured summaryRows (sum, avg, count).",
  inputSchema: z.toJSONSchema(CreateSpreadsheetArgsSchema, { io: "input" }),
};

/** Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) by prefixing an apostrophe. */
export function neutralizeSpreadsheetText(value: string): string {
  return neutralizeFormulaCell(value);
}

const NUMBER_FORMATS: Record<ColumnType, string | undefined> = {
  text: undefined,
  currency_brl: "R$ #,##0.00",
  integer: "#,##0",
  decimal: "#,##0.00",
  percent: "0.0%",
  date: "dd/mm/yyyy",
};

const EXCEL_SUMMARY_FUNCTIONS: Record<SummaryOp, string> = {
  sum: "SUM",
  avg: "AVERAGE",
  count: "COUNT",
};

function excelColumnLetter(indexOneBased: number): string {
  let n = indexOneBased;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned =
    raw
      .replace(/[:\\/?*[\]]/g, "_")
      .replace(/^'+|'+$/g, "")
      .trim() || "Planilha";
  const base = cleaned.slice(0, 31);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  for (;;) {
    const tag = ` (${suffix})`;
    const candidate = `${base.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
}

function normalizeSpreadsheetFileName(rawName: string, format: "xlsx" | "csv"): string {
  const base =
    rawName
      .trim()
      .replace(/[\\/:"*?<>|\r\n]+/g, "-")
      .replace(/\.(?:xlsx|csv)$/i, "")
      .trim() || "spreadsheet";
  return `${base}.${format}`;
}

function coerceCellValue(
  raw: unknown,
  type: ColumnType = "text",
): string | number | boolean | Date | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === "string") {
    if (type === "date" && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(raw.trim())) {
      const iso = raw.trim().length === 10 ? `${raw.trim()}T00:00:00.000Z` : raw.trim();
      const parsed = new Date(iso);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    if (type === "integer" || type === "decimal" || type === "currency_brl" || type === "percent") {
      const numeric = Number(raw.trim());
      if (raw.trim() !== "" && Number.isFinite(numeric)) return numeric;
    }
    return neutralizeSpreadsheetText(raw);
  }
  return neutralizeSpreadsheetText(JSON.stringify(raw));
}

function formatCsvCell(raw: unknown, type: ColumnType = "text"): string {
  const value = coerceCellValue(raw, type);
  if (value === null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = typeof value === "string" ? value : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function computeSummaryStat(
  values: Array<string | number | boolean | Date | null>,
  op: SummaryOp,
): number {
  if (op === "count") {
    return values.filter((v) => v !== null && v !== "").length;
  }
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const total = nums.reduce((acc, n) => acc + n, 0);
  if (op === "sum") return total;
  return nums.length > 0 ? total / nums.length : 0;
}

function estimateColumnWidth(
  header: string,
  values: Array<string | number | boolean | Date | null>,
  explicitWidth?: number,
): number {
  if (explicitWidth !== undefined) return explicitWidth;
  let maxLen = header.length;
  const sample = values.slice(0, 200);
  for (const val of sample) {
    if (val === null) continue;
    const len = val instanceof Date ? 10 : String(val).length;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(45, Math.max(12, maxLen + 3));
}

function validateLimits(parsed: CreateSpreadsheetInput): string | undefined {
  let totalRows = 0;
  for (const sheet of parsed.sheets) {
    if (sheet.columns.length > SPREADSHEET_MAX_COLUMNS) {
      return `Sheet "${sheet.name}" has ${sheet.columns.length} columns; maximum is ${SPREADSHEET_MAX_COLUMNS} columns per sheet.`;
    }
    totalRows += sheet.rows.length;
    if (totalRows > SPREADSHEET_MAX_ROWS) {
      return `Spreadsheet has ${totalRows} rows; maximum is ${SPREADSHEET_MAX_ROWS} rows per call.`;
    }
  }
  if (parsed.format === "csv" && parsed.sheets.length > 1) {
    return "CSV spreadsheets support only 1 sheet; use format: 'xlsx' for multiple sheets.";
  }
  return undefined;
}

export async function buildSpreadsheetBytes(
  parsed: CreateSpreadsheetInput,
  signal?: AbortSignal,
): Promise<{
  bytes: Uint8Array;
  format: "xlsx" | "csv";
  mimeType: string;
  fileName: string;
  totalRows: number;
}> {
  const format = parsed.format ?? "xlsx";
  const fileName = normalizeSpreadsheetFileName(parsed.name, format);
  const totalRows = parsed.sheets.reduce((acc, sheet) => acc + sheet.rows.length, 0);

  if (format === "csv") {
    const sheet = parsed.sheets[0]!;
    const headerLine = sheet.columns
      .map((col) => formatCsvCell(neutralizeSpreadsheetText(col.header), "text"))
      .join(",");
    const dataLines = sheet.rows.map((row) =>
      sheet.columns.map((col) => formatCsvCell(row[col.key], col.type)).join(","),
    );
    const csvText = [headerLine, ...dataLines].join("\r\n");
    return {
      bytes: new TextEncoder().encode(csvText),
      format,
      mimeType: "text/csv",
      fileName,
      totalRows,
    };
  }

  // ExcelJS is loaded dynamically only when an .xlsx spreadsheet is generated.
  const ExcelJS = await import("exceljs");
  const WorkbookCtor = ExcelJS.default?.Workbook ?? ExcelJS.Workbook;
  const workbook = new WorkbookCtor();
  workbook.created = new Date();
  const usedNames = new Set<string>();

  for (const sheetInput of parsed.sheets) {
    signal?.throwIfAborted();
    const safeName = sanitizeSheetName(sheetInput.name, usedNames);
    const worksheet = workbook.addWorksheet(safeName, {
      views:
        sheetInput.freezeHeader === false ? undefined : [{ state: "frozen", xSplit: 0, ySplit: 1 }],
    });

    const columnValuesByKey = new Map<string, Array<string | number | boolean | Date | null>>();
    for (const col of sheetInput.columns) {
      columnValuesByKey.set(
        col.key,
        sheetInput.rows.map((row) => coerceCellValue(row[col.key], col.type)),
      );
    }

    worksheet.columns = sheetInput.columns.map((col) => ({
      header: neutralizeSpreadsheetText(col.header),
      key: col.key,
      width: estimateColumnWidth(col.header, columnValuesByKey.get(col.key) ?? [], col.width),
      style: NUMBER_FORMATS[col.type ?? "text"]
        ? { numFmt: NUMBER_FORMATS[col.type ?? "text"] }
        : undefined,
    }));

    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF3F4F6" },
    };

    for (let rowIndex = 0; rowIndex < sheetInput.rows.length; rowIndex++) {
      const record: Record<string, string | number | boolean | Date | null> = {};
      for (const col of sheetInput.columns) {
        record[col.key] = columnValuesByKey.get(col.key)![rowIndex] ?? null;
      }
      const added = worksheet.addRow(record);
      sheetInput.columns.forEach((col, colIndex) => {
        const fmt = NUMBER_FORMATS[col.type ?? "text"];
        if (fmt) added.getCell(colIndex + 1).numFmt = fmt;
      });
    }

    if (sheetInput.autoFilter !== false && sheetInput.columns.length > 0) {
      worksheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: sheetInput.columns.length },
      };
    }

    if (sheetInput.summaryRows && sheetInput.summaryRows.length > 0 && sheetInput.rows.length > 0) {
      const lastDataRow = sheetInput.rows.length + 1;
      for (const summary of sheetInput.summaryRows) {
        const excelRow = worksheet.addRow([]);
        excelRow.font = { bold: true };
        sheetInput.columns.forEach((col, index) => {
          const cell = excelRow.getCell(index + 1);
          const op = summary.ops[col.key];
          if (op) {
            const letter = excelColumnLetter(index + 1);
            const result = computeSummaryStat(columnValuesByKey.get(col.key) ?? [], op);
            cell.value = {
              formula: `${EXCEL_SUMMARY_FUNCTIONS[op]}(${letter}2:${letter}${lastDataRow})`,
              result,
            };
            const fmt = op === "count" ? "#,##0" : NUMBER_FORMATS[col.type ?? "text"];
            if (fmt) cell.numFmt = fmt;
          } else if (index === 0 && summary.label) {
            cell.value = neutralizeSpreadsheetText(summary.label);
          }
        });
      }
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const buffer = await Promise.race([
    workbook.xlsx.writeBuffer(),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("Spreadsheet generation timed out")),
        SPREADSHEET_WRITE_TIMEOUT_MS,
      );
    }),
  ]).finally(() => clearTimeout(timer));

  return {
    bytes: new Uint8Array(buffer),
    format,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName,
    totalRows,
  };
}

export async function executeCreateSpreadsheetTool(
  deps: Pick<ExecutorDeps, "prisma" | "artifacts" | "maxUploadSizeBytes">,
  input: {
    run: {
      id: string;
      spaceId: string;
      userId: string;
      threadId: string;
      botId: string;
      trigger: string;
    };
    groupId?: string;
    executionId: string;
    args: Record<string, unknown>;
    signal?: AbortSignal;
    publish: (block: Extract<MessageBlock, { kind: "image" | "file" }>) => Promise<void>;
  },
) {
  if (!deps.artifacts) return { error: "Artifact storage is unavailable." };
  const validated = CreateSpreadsheetArgsSchema.safeParse(input.args);
  if (!validated.success) {
    return {
      error: validated.error.issues.map((issue) => issue.message).join("; ") || "Invalid input",
    };
  }
  const limitError = validateLimits(validated.data);
  if (limitError) return { error: limitError };

  const maxBytes = Math.min(SPREADSHEET_MAX_BYTES, deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES);
  const built = await buildSpreadsheetBytes(validated.data, input.signal);
  if (built.bytes.byteLength > maxBytes) {
    return {
      error: `Generated spreadsheet (${built.bytes.byteLength} bytes) exceeds the ${maxBytes} byte limit.`,
    };
  }

  const attached = await attachWorkspaceFileToThread(
    {
      prisma: deps.prisma,
      artifacts: deps.artifacts,
      maxUploadSizeBytes: maxBytes,
    },
    {
      spaceId: input.run.spaceId,
      userId: input.run.userId,
      botId: input.run.botId,
      groupId: input.groupId,
      runId: input.run.id,
      filePath: built.fileName,
      bytes: built.bytes,
      operationId: input.executionId,
      name: built.fileName,
      description: validated.data.description,
    },
  );
  await input.publish(attached.block);
  return {
    ok: true,
    artifactId: attached.artifactId,
    name: built.fileName,
    format: built.format,
    mimeType: built.mimeType,
    bytes: built.bytes.byteLength,
    sheets: validated.data.sheets.length,
    rows: built.totalRows,
  };
}

function cellText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === "object") {
    const obj = raw as {
      result?: unknown;
      richText?: Array<{ text?: string }>;
      text?: unknown;
    };
    if ("result" in obj && obj.result !== undefined && obj.result !== null) {
      return cellText(obj.result);
    }
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part) => part.text ?? "").join("");
    }
    if ("text" in obj && obj.text !== undefined) {
      return String(obj.text);
    }
    return "";
  }
  return String(raw);
}

/** Extracts sheet names and bounded string rows from an `.xlsx` buffer via lazy `exceljs`. */
export async function readXlsxTableRows(
  bytes: Uint8Array,
  requestedSheet?: string,
  maxRows = SPREADSHEET_MAX_ROWS,
): Promise<{ sheets: string[]; activeSheet: string; tableRows: string[][]; totalRows: number }> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const sheets = workbook.worksheets.map((ws) => ws.name);
  const worksheet =
    (requestedSheet ? workbook.getWorksheet(requestedSheet) : undefined) ?? workbook.worksheets[0];
  if (!worksheet) {
    return { sheets, activeSheet: requestedSheet ?? "", tableRows: [], totalRows: 0 };
  }
  const tableRows: string[][] = [];
  let totalDataRows = 0;
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber > 1) totalDataRows += 1;
    if (tableRows.length >= maxRows + 1) return;
    const rawValues = Array.isArray(row.values) ? row.values.slice(1) : [];
    // ExcelJS leaves blank cells as holes, which `map` skips: Array.from turns each one into empty text.
    const clipped = Array.from(rawValues.slice(0, SPREADSHEET_PREVIEW_MAX_COLUMNS), cellText);
    if (clipped.some((v) => v.trim() !== "")) tableRows.push(clipped);
  });
  return {
    sheets,
    activeSheet: worksheet.name,
    tableRows,
    totalRows: totalDataRows,
  };
}

/** Parses a CSV or XLSX artifact buffer into a bounded table preview (max 200 data rows x 50 cols). */
export async function parseSpreadsheetPreview(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  requestedSheet?: string,
): Promise<SpreadsheetPreview> {
  const isCsv =
    mimeType === "text/csv" ||
    mimeType === "application/csv" ||
    fileName.toLowerCase().endsWith(".csv");
  if (isCsv) {
    const text = new TextDecoder("utf-8").decode(bytes);
    const allRecords = parseCsvRecords(text);
    const [headerRow = [], ...dataRows] = allRecords;
    const colTruncated = allRecords.some((row) => row.length > SPREADSHEET_PREVIEW_MAX_COLUMNS);
    const headers = headerRow.slice(0, SPREADSHEET_PREVIEW_MAX_COLUMNS);
    const rows = dataRows
      .slice(0, SPREADSHEET_PREVIEW_MAX_ROWS)
      .map((row) => headers.map((_, index) => row[index] ?? ""));
    return {
      sheets: ["Sheet 1"],
      activeSheet: "Sheet 1",
      headers,
      rows,
      totalRows: dataRows.length,
      truncated: dataRows.length > SPREADSHEET_PREVIEW_MAX_ROWS || colTruncated,
    };
  }
  const xlsx = await readXlsxTableRows(bytes, requestedSheet, SPREADSHEET_PREVIEW_MAX_ROWS);
  const [headerRow = [], ...dataRows] = xlsx.tableRows;
  // A short first row (a title over the table) must not hide the columns below it.
  const width = Math.max(0, ...xlsx.tableRows.map((row) => row.length));
  const headers = Array.from({ length: width }, (_, index) => headerRow[index] ?? "");
  const rows = dataRows
    .slice(0, SPREADSHEET_PREVIEW_MAX_ROWS)
    .map((row) => headers.map((_, index) => row[index] ?? ""));
  return {
    sheets: xlsx.sheets,
    activeSheet: xlsx.activeSheet,
    headers,
    rows,
    totalRows: xlsx.totalRows,
    truncated: xlsx.totalRows > SPREADSHEET_PREVIEW_MAX_ROWS,
  };
}
