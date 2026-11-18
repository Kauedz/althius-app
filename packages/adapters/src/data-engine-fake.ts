import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  DataDescribeOutput,
  DataEngine,
  DataEngineScope,
  DataExportInput,
  DataExportOutput,
  DataLoadInput,
  DataLoadOutput,
  DataShowInput,
  DataSqlOutput,
  DataTableSummary,
} from "@althius/adapter-kit";
import { DataFailure } from "@althius/adapter-kit";
import type { DataArtifactPayload, DataCellValue, DataColumn } from "@althius/contracts";
import { DATA_LIMITS, DATA_RESULTS_SCHEMA } from "@althius/contracts";
import { csvFormatRows, dsvFormat } from "d3-dsv";
import { resolveBotDataPath, validateReadOnlyDataSql } from "./data-sql-validator.js";

type StoredRow = Record<string, DataCellValue>;

interface StoredTable {
  name: string;
  columns: DataColumn[];
  rows: StoredRow[];
}

const VALID_TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

function inferTableName(sourcePath: string, explicit?: string): string {
  if (explicit) {
    if (!VALID_TABLE_NAME.test(explicit)) {
      throw new DataFailure({
        code: "invalid_input",
        message: "Table name must start with a letter or underscore (letters, digits, _ only).",
      });
    }
    return explicit;
  }
  const stem = path.basename(sourcePath, path.extname(sourcePath)).replace(/[^A-Za-z0-9_]+/g, "_");
  const normalized = /^[A-Za-z_]/.test(stem) ? stem : `t_${stem || "data"}`;
  return normalized.slice(0, 63);
}

/** Parses Brazilian decimal formatted numbers (e.g. `1.234,56` or `12,50`) or ISO numbers cleanly. */
function parseScalar(raw: unknown): DataCellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw;
  const text = String(raw).trim();
  if (!text) return null;
  if (/^-?\d+$/.test(text)) {
    const n = Number(text);
    return Number.isSafeInteger(n) ? n : text;
  }
  if (/^-?\d+\.\d+$/.test(text)) {
    return Number(text);
  }
  // pt-BR thousands dot + comma decimal, or plain comma decimal (e.g. "1.234,56" or "42,50")
  if (/^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d+$/.test(text)) {
    const normalized = text.replaceAll(".", "").replace(",", ".");
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (text.toLowerCase() === "true") return true;
  if (text.toLowerCase() === "false") return false;
  return text;
}

function summarizeColumns(columns: string[], rows: StoredRow[]): DataColumn[] {
  return columns.slice(0, DATA_LIMITS.describeColumnsMax).map((colName) => {
    let nulls = 0;
    const distinct = new Set<string>();
    const samples: string[] = [];
    let inferredType: "BIGINT" | "DOUBLE" | "BOOLEAN" | "VARCHAR" | null = null;
    let minVal: string | null = null;
    let maxVal: string | null = null;

    for (const row of rows) {
      const v = row[colName];
      if (v === null || v === undefined) {
        nulls++;
        continue;
      }
      const str = String(v);
      distinct.add(str);
      if (
        samples.length < DATA_LIMITS.sampleValues &&
        !samples.includes(str.slice(0, DATA_LIMITS.sampleChars))
      ) {
        samples.push(str.slice(0, DATA_LIMITS.sampleChars));
      }
      if (typeof v === "number") {
        const nextType = Number.isInteger(v) ? "BIGINT" : "DOUBLE";
        inferredType =
          inferredType === null
            ? nextType
            : inferredType === nextType
              ? inferredType
              : (inferredType === "BIGINT" && nextType === "DOUBLE") ||
                  (inferredType === "DOUBLE" && nextType === "BIGINT")
                ? "DOUBLE"
                : "VARCHAR";
      } else if (typeof v === "boolean") {
        inferredType = inferredType === null || inferredType === "BOOLEAN" ? "BOOLEAN" : "VARCHAR";
      } else {
        inferredType = "VARCHAR";
      }
      if (minVal === null || str < minVal) minVal = str;
      if (maxVal === null || str > maxVal) maxVal = str;
    }

    const total = rows.length || 1;
    return {
      name: colName,
      type: inferredType ?? "VARCHAR",
      nullPct: Math.round((nulls / total) * 1000) / 10,
      approxUnique: distinct.size,
      min: minVal,
      max: maxVal,
      sample: samples,
    };
  });
}

function truncateSqlResult(
  columns: DataColumn[],
  rows: StoredRow[],
  limit: number,
  resultTable?: string,
): DataSqlOutput {
  const effectiveLimit = Math.min(Math.max(1, limit), DATA_LIMITS.sqlRowsMax);
  const sliced: StoredRow[] = [];
  let bytes = 0;
  let truncated = rows.length > effectiveLimit;

  for (const row of rows.slice(0, effectiveLimit)) {
    const rowBytes = Buffer.byteLength(JSON.stringify(row), "utf8");
    if (sliced.length > 0 && bytes + rowBytes > DATA_LIMITS.sqlBytesMax) {
      truncated = true;
      break;
    }
    bytes += rowBytes;
    sliced.push(row);
  }

  return {
    ...(resultTable ? { resultTable } : {}),
    columns,
    rows: sliced,
    rowCount: rows.length,
    truncated,
  };
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  if (tabs > semis && tabs > commas) return "\t";
  if (semis > commas) return ";";
  return ",";
}

function parseDsvRecords(text: string, explicitDelimiter?: string): StoredRow[] {
  const cleaned = text.replace(/^\uFEFF/, "");
  const delimiter = explicitDelimiter || detectDelimiter(cleaned);
  const parsed = dsvFormat(delimiter).parse(cleaned);
  return parsed.map((rawRow) => {
    const row: StoredRow = {};
    for (const [k, v] of Object.entries(rawRow)) {
      row[k] = parseScalar(v);
    }
    return row;
  });
}

/**
 * Deterministic offline in-memory `DataEngine` for F4 validation and testing.
 * Keeps state strictly isolated per `(spaceId, botId)` without touching any native binary.
 */
export class FakeDataEngine implements DataEngine {
  private readonly dbs = new Map<string, Map<string, StoredTable>>();
  private readonly seqByDb = new Map<string, number>();

  private dbKey(scope: DataEngineScope): string {
    return `${scope.spaceId}:${scope.botId}`;
  }

  private getDb(scope: DataEngineScope): Map<string, StoredTable> {
    const key = this.dbKey(scope);
    let db = this.dbs.get(key);
    if (!db) {
      db = new Map();
      this.dbs.set(key, db);
    }
    return db;
  }

  private nextResultName(scope: DataEngineScope): string {
    const key = this.dbKey(scope);
    const n = (this.seqByDb.get(key) ?? 0) + 1;
    this.seqByDb.set(key, n);
    return `${DATA_RESULTS_SCHEMA}.q_${n}`;
  }

  private checkSignal(options?: { signal?: AbortSignal; timeoutMs?: number }, elapsedMs = 0) {
    if (options?.signal?.aborted) {
      throw new DataFailure({ code: "cancelled", message: "Query was cancelled." });
    }
    if (options?.timeoutMs !== undefined && elapsedMs > options.timeoutMs) {
      throw new DataFailure({ code: "timeout", message: "Query exceeded the time limit." });
    }
  }

  async load(
    scope: DataEngineScope,
    input: DataLoadInput,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DataLoadOutput> {
    this.checkSignal(options);
    const filePath = resolveBotDataPath(scope.botRoot, input.source);
    let rawBuffer: Buffer;
    try {
      rawBuffer = readFileSync(filePath);
    } catch {
      throw new DataFailure({
        code: "source_not_found",
        message: `File not found in workspace: ${input.source}`,
      });
    }

    const ext = path.extname(filePath).toLowerCase();
    const kind =
      input.kind && input.kind !== "auto"
        ? input.kind
        : ext === ".tsv"
          ? "tsv"
          : ext === ".json" || ext === ".ndjson"
            ? "json"
            : ext === ".xlsx"
              ? "xlsx"
              : ext === ".parquet"
                ? "parquet"
                : "csv";

    let rows: StoredRow[];
    if (kind === "csv" || kind === "tsv") {
      rows = parseDsvRecords(rawBuffer.toString("utf8"), kind === "tsv" ? "\t" : input.delimiter);
    } else if (kind === "json") {
      const text = rawBuffer.toString("utf8").trim();
      const parsed = text.startsWith("[")
        ? (JSON.parse(text) as Array<Record<string, unknown>>)
        : text
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => JSON.parse(line) as Record<string, unknown>);
      rows = parsed.map((obj) => {
        const row: StoredRow = {};
        for (const [k, v] of Object.entries(obj)) row[k] = parseScalar(v);
        return row;
      });
    } else if (kind === "xlsx") {
      const ExcelJS = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(rawBuffer as unknown as ArrayBuffer);
      const ws = input.sheet ? wb.getWorksheet(input.sheet) : wb.worksheets[0];
      if (!ws) {
        throw new DataFailure({ code: "source_not_found", message: "Worksheet not found." });
      }
      const headers: string[] = [];
      rows = [];
      ws.eachRow((excelRow, rowNumber) => {
        const vals = Array.isArray(excelRow.values) ? excelRow.values.slice(1) : [];
        if (rowNumber === 1) {
          for (let i = 0; i < vals.length; i++) {
            headers.push(String(vals[i] ?? `col_${i + 1}`).trim() || `col_${i + 1}`);
          }
          return;
        }
        const row: StoredRow = {};
        for (let i = 0; i < headers.length; i++) {
          row[headers[i]!] = parseScalar(vals[i]);
        }
        rows.push(row);
      });
    } else {
      throw new DataFailure({
        code: "engine_unavailable",
        message: "Parquet loading requires the DuckDB engine.",
      });
    }

    const tableName = inferTableName(input.source, input.name);
    const colNames = rows.length > 0 ? Object.keys(rows[0]!) : [];
    const table: StoredTable = {
      name: tableName,
      columns: summarizeColumns(colNames, rows),
      rows,
    };

    const db = this.getDb(scope);
    if (input.replace === false && db.has(tableName)) {
      throw new DataFailure({
        code: "invalid_input",
        message: `Table "${tableName}" already exists.`,
      });
    }
    db.set(tableName, table);

    return {
      tables: [
        {
          name: table.name,
          rowCount: table.rows.length,
          columns: table.columns,
          sampleRows: table.rows.slice(0, DATA_LIMITS.sampleValues),
        },
      ],
    };
  }

  async describe(
    scope: DataEngineScope,
    target?: string,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DataDescribeOutput> {
    this.checkSignal(options);
    const db = this.getDb(scope);
    const summaries: DataTableSummary[] = [...db.values()].map((t) => ({
      name: t.name,
      rowCount: t.rows.length,
      columns: t.columns,
    }));

    if (!target) {
      return { tables: summaries };
    }
    const table = db.get(target);
    if (!table) {
      throw new DataFailure({
        code: "table_not_found",
        message: `Table "${target}" does not exist in this assistant's database.`,
      });
    }
    return {
      tables: summaries,
      target: {
        name: table.name,
        rowCount: table.rows.length,
        columns: table.columns,
        sampleRows: table.rows.slice(0, DATA_LIMITS.sampleValues),
      },
    };
  }

  async sql(
    scope: DataEngineScope,
    rawSql: string,
    options?: { limit?: number; name?: string; signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DataSqlOutput> {
    this.checkSignal(options);
    if (options?.timeoutMs !== undefined && options.timeoutMs <= 0) {
      this.checkSignal(options, 1);
    }

    const { normalizedSql, verb } = validateReadOnlyDataSql(rawSql, { botRoot: scope.botRoot });
    const db = this.getDb(scope);
    const limit = options?.limit ?? DATA_LIMITS.sqlRowsDefault;

    if (verb === "SHOW") {
      const tables = [...db.values()];
      const cols: DataColumn[] = [{ name: "name", type: "VARCHAR" }];
      return truncateSqlResult(
        cols,
        tables.map((t) => ({ name: t.name })),
        limit,
      );
    }

    if (verb === "DESCRIBE" || verb === "DESC" || verb === "SUMMARIZE") {
      const tableName = normalizedSql.split(/\s+/)[1]?.replace(/^"|"$/g, "");
      const table = tableName ? db.get(tableName) : undefined;
      if (!table) {
        throw new DataFailure({
          code: "table_not_found",
          message: `Table "${tableName ?? ""}" was not found.`,
        });
      }
      const cols: DataColumn[] = [
        { name: "column_name", type: "VARCHAR" },
        { name: "column_type", type: "VARCHAR" },
      ];
      return truncateSqlResult(
        cols,
        table.columns.map((c) => ({ column_name: c.name, column_type: c.type })),
        limit,
      );
    }

    const resultRows = this.evaluateSelect(db, normalizedSql);
    const colNames = resultRows.length > 0 ? Object.keys(resultRows[0]!) : [];
    const columns = summarizeColumns(colNames, resultRows);
    const resultName = options?.name
      ? `${DATA_RESULTS_SCHEMA}.${options.name}`
      : this.nextResultName(scope);

    db.set(resultName, {
      name: resultName,
      columns,
      rows: resultRows,
    });

    return truncateSqlResult(columns, resultRows, limit, resultName);
  }

  private evaluateSelect(db: Map<string, StoredTable>, sql: string): StoredRow[] {
    const fromMatch = /\bFROM\s+([A-Za-z0-9_.]+)/i.exec(sql);
    const tableName = fromMatch?.[1];
    if (!tableName) {
      if (/^SELECT\s+1\b/i.test(sql)) return [{ "1": 1 }];
      throw new DataFailure({
        code: "sql_error",
        message: "FakeDataEngine requires a FROM <table> clause.",
      });
    }
    const table = db.get(tableName);
    if (!table) {
      throw new DataFailure({
        code: "table_not_found",
        message: `Table "${tableName}" does not exist.`,
      });
    }

    let rows = [...table.rows];
    const whereMatch = /\bWHERE\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*'([^']*)'/i.exec(sql);
    if (whereMatch) {
      const [, col, val] = whereMatch;
      rows = rows.filter((r) => String(r[col!] ?? "") === val);
    }

    const selectMatch = /^SELECT\s+([\s\S]+?)\s+FROM\b/i.exec(sql);
    const selectList = selectMatch?.[1]?.trim() ?? "*";

    const groupMatch = /\bGROUP\s+BY\s+([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql);
    if (groupMatch) {
      const groupCol = groupMatch[1]!;
      const buckets = new Map<string, StoredRow[]>();
      for (const r of rows) {
        const key = String(r[groupCol] ?? "null");
        const arr = buckets.get(key) ?? [];
        arr.push(r);
        buckets.set(key, arr);
      }
      const sumMatch =
        /SUM\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)(?:\s+AS\s+([A-Za-z_][A-Za-z0-9_]*))?/i.exec(
          selectList,
        );
      const countMatch = /COUNT\(\s*\*\s*\)(?:\s+AS\s+([A-Za-z_][A-Za-z0-9_]*))?/i.exec(selectList);
      return [...buckets.entries()].map(([key, bucket]) => {
        const out: StoredRow = { [groupCol]: key };
        if (countMatch) out[countMatch[1] ?? "count"] = bucket.length;
        if (sumMatch) {
          const sumCol = sumMatch[1]!;
          out[sumMatch[2] ?? "sum"] = bucket.reduce((acc, row) => {
            const v = row[sumCol];
            return acc + (typeof v === "number" ? v : 0);
          }, 0);
        }
        return out;
      });
    }

    if (/^COUNT\(\s*\*\s*\)(?:\s+AS\s+([A-Za-z_][A-Za-z0-9_]*))?$/i.test(selectList)) {
      const alias =
        /^COUNT\(\s*\*\s*\)\s+AS\s+([A-Za-z_][A-Za-z0-9_]*)$/i.exec(selectList)?.[1] ?? "count";
      return [{ [alias]: rows.length }];
    }

    if (selectList !== "*") {
      const requested = selectList
        .split(",")
        .map((c) => c.trim().replace(/^"|"$/g, ""))
        .filter(Boolean);
      rows = rows.map((row) => {
        const projected: StoredRow = {};
        for (const col of requested) {
          projected[col] = row[col] ?? null;
        }
        return projected;
      });
    }

    const limitMatch = /\bLIMIT\s+(\d+)\b/i.exec(sql);
    if (limitMatch) {
      rows = rows.slice(0, Number(limitMatch[1]));
    }
    return rows;
  }

  async show(
    scope: DataEngineScope,
    input: DataShowInput,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DataArtifactPayload> {
    this.checkSignal(options);
    const db = this.getDb(scope);
    let columns: DataColumn[];
    let rows: StoredRow[];

    if (input.table) {
      const t = db.get(input.table);
      if (!t) {
        throw new DataFailure({
          code: "table_not_found",
          message: `Table "${input.table}" not found.`,
        });
      }
      columns = t.columns;
      rows = t.rows;
    } else if (input.sql) {
      const res = await this.sql(scope, input.sql, {
        limit: DATA_LIMITS.sqlRowsMax,
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      });
      columns = res.columns;
      rows = res.rows;
    } else {
      throw new DataFailure({
        code: "invalid_input",
        message: "Provide either table or sql to data_show.",
      });
    }

    const cap =
      input.kind === "chart"
        ? Math.min(input.chart?.limit ?? 100, DATA_LIMITS.chartMaxMarks)
        : DATA_LIMITS.sqlRowsMax;
    const bounded = truncateSqlResult(columns, rows, cap);
    return {
      version: 1,
      title: input.title?.trim() || input.table || "Data result",
      kind: input.kind,
      ...(input.sql ? { sql: input.sql } : {}),
      columns: bounded.columns,
      rows: bounded.rows,
      totalRows: bounded.rowCount,
      truncated: bounded.truncated,
      ...(input.chart ? { chart: input.chart } : {}),
    };
  }

  async exportFile(
    scope: DataEngineScope,
    input: DataExportInput,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<DataExportOutput> {
    this.checkSignal(options);
    const db = this.getDb(scope);
    const table = db.get(input.target);
    if (!table) {
      throw new DataFailure({
        code: "table_not_found",
        message: `Table "${input.target}" not found.`,
      });
    }
    const outPath = resolveBotDataPath(scope.botRoot, input.path);
    const fmt = input.format ?? (outPath.endsWith(".json") ? "json" : "csv");
    const content =
      fmt === "json"
        ? JSON.stringify(table.rows, null, 2)
        : csvFormatRows([
            table.columns.map((c) => c.name),
            ...table.rows.map((r) => table.columns.map((c) => String(r[c.name] ?? ""))),
          ]);
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > DATA_LIMITS.exportBytesMax) {
      throw new DataFailure({ code: "output_too_large", message: "Export exceeds size limit." });
    }
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, content, "utf8");
    return { path: input.path, bytes, rows: table.rows.length };
  }
}
