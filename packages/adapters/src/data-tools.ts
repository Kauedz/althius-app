// Data tools definition and runtime dispatcher inspired by OpenMausBot server/data/tools.ts (Apache-2.0).

import path from "node:path";
import type { ConnectorTool, DataEngine, DataEngineScope } from "@althius/adapter-kit";
import { DataFailure } from "@althius/adapter-kit";
import type { DataChartSpec, MessageBlock } from "@althius/contracts";
import { DATA_LIMITS, DATA_TOOL_NAMES } from "@althius/contracts";
import { FakeDataEngine } from "./data-engine-fake.js";
import type { ExecutorDeps } from "./executor-deps.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";

export const DATA_TOOL_NAMES_SET: ReadonlySet<string> = new Set(DATA_TOOL_NAMES);

export const DATA_INSTRUCTIONS =
  "For tabular data analysis across CSV, TSV, JSON, or XLSX files in your workspace, use the DuckDB-dialect data tools: load files first with data_load, inspect columns with data_describe before writing queries, run read-only single statements with data_sql (aggregate in SQL before charting), publish tables or charts to chat with data_show, and export CSV/JSON with data_export. All results are bounded and truncated to fit context.";

const IDENT_PATTERN = "^[A-Za-z_][A-Za-z0-9_]{0,62}$";

export const DATA_TOOLS: ConnectorTool[] = [
  {
    name: "data_load",
    description:
      "Load a CSV, TSV, JSON, NDJSON, or XLSX file from this assistant's workspace folder into a named table for analysis. Returns columns, row count, and sample values.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", minLength: 1, maxLength: 500 },
        name: { type: "string", pattern: IDENT_PATTERN },
        kind: { type: "string", enum: ["auto", "csv", "tsv", "parquet", "json", "xlsx"] },
        sheet: { type: "string", maxLength: 200 },
        replace: { type: "boolean" },
        delimiter: { type: "string", minLength: 1, maxLength: 4 },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "data_describe",
    description:
      "Inspect loaded tables or a specific table's columns, null rates, approximate unique counts, min/max values, and samples before writing SQL.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", minLength: 1, maxLength: 200 },
      },
      additionalProperties: false,
    },
    readOnly: true,
  },
  {
    name: "data_sql",
    description: `Execute one read-only DuckDB SQL query (SELECT, WITH, DESCRIBE, SUMMARIZE, SHOW). Materializes a bounded result table and returns up to ${DATA_LIMITS.sqlRowsMax} rows (default ${DATA_LIMITS.sqlRowsDefault}).`,
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string", minLength: 1, maxLength: 100_000 },
        limit: { type: "integer", minimum: 1, maximum: DATA_LIMITS.sqlRowsMax },
        name: { type: "string", pattern: IDENT_PATTERN },
      },
      required: ["sql"],
      additionalProperties: false,
    },
    readOnly: true,
  },
  {
    name: "data_show",
    description:
      "Publish a compact interactive table or chart artifact in the chat with an Open link. Aggregate rows in SQL before showing a chart.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", maxLength: 200 },
        sql: { type: "string", minLength: 1, maxLength: 100_000 },
        table: { type: "string", minLength: 1, maxLength: 200 },
        kind: { type: "string", enum: ["table", "chart"] },
        chart: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["bar", "line", "pie"] },
            x: { type: "string", minLength: 1, maxLength: 200 },
            y: { type: "string", minLength: 1, maxLength: 200 },
            agg: { type: "string", enum: ["count", "sum", "avg", "min", "max"] },
            limit: { type: "integer", minimum: 1, maximum: 200 },
          },
          required: ["type", "x"],
          additionalProperties: false,
        },
      },
      required: ["kind"],
      additionalProperties: false,
    },
  },
  {
    name: "data_export",
    description:
      "Export a loaded table or SQL query result table as CSV or JSON inside this assistant's workspace folder.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", minLength: 1, maxLength: 200 },
        path: { type: "string", minLength: 1, maxLength: 500 },
        format: { type: "string", enum: ["csv", "json"] },
      },
      required: ["target", "path"],
      additionalProperties: false,
    },
  },
];

let sharedDefaultEngine: DataEngine | null = null;
function defaultEngine(): DataEngine {
  if (!sharedDefaultEngine) sharedDefaultEngine = new FakeDataEngine();
  return sharedDefaultEngine;
}

export function resolveDataEngineScope(
  deps: Pick<ExecutorDeps, "dataDir">,
  run: { spaceId: string; botId: string },
  overrideRoot?: string,
): DataEngineScope {
  const botRoot =
    overrideRoot ?? path.join(deps.dataDir || "./data", "workspaces", run.spaceId, run.botId);
  return {
    spaceId: run.spaceId,
    botId: run.botId,
    botRoot,
  };
}

export async function executeDataTool(
  deps: Pick<
    ExecutorDeps,
    "prisma" | "artifacts" | "maxUploadSizeBytes" | "dataDir" | "dataEngine"
  >,
  input: {
    name: string;
    run: {
      id: string;
      spaceId: string;
      userId: string;
      threadId: string;
      botId: string;
    };
    groupId?: string;
    executionId: string;
    args: Record<string, unknown>;
    botRoot?: string;
    signal?: AbortSignal;
    publish: (block: Extract<MessageBlock, { kind: "image" | "file" }>) => Promise<void>;
  },
): Promise<Record<string, unknown>> {
  const engine = deps.dataEngine ?? defaultEngine();
  const scope = resolveDataEngineScope(deps, input.run, input.botRoot);

  try {
    switch (input.name) {
      case "data_load":
        return (await engine.load(
          scope,
          {
            source: String(input.args.source ?? ""),
            name: input.args.name === undefined ? undefined : String(input.args.name),
            kind: input.args.kind as
              | "auto"
              | "csv"
              | "tsv"
              | "parquet"
              | "json"
              | "xlsx"
              | undefined,
            sheet: input.args.sheet === undefined ? undefined : String(input.args.sheet),
            replace: typeof input.args.replace === "boolean" ? input.args.replace : undefined,
            delimiter:
              input.args.delimiter === undefined ? undefined : String(input.args.delimiter),
          },
          { signal: input.signal, timeoutMs: DATA_LIMITS.sqlTimeoutMs },
        )) as unknown as Record<string, unknown>;

      case "data_describe":
        return (await engine.describe(
          scope,
          input.args.target === undefined ? undefined : String(input.args.target),
          { signal: input.signal, timeoutMs: DATA_LIMITS.sqlTimeoutMs },
        )) as unknown as Record<string, unknown>;

      case "data_sql":
        return (await engine.sql(scope, String(input.args.sql ?? ""), {
          limit: typeof input.args.limit === "number" ? input.args.limit : undefined,
          name: input.args.name === undefined ? undefined : String(input.args.name),
          signal: input.signal,
          timeoutMs: DATA_LIMITS.sqlTimeoutMs,
        })) as unknown as Record<string, unknown>;

      case "data_show": {
        const payload = await engine.show(
          scope,
          {
            title: input.args.title === undefined ? undefined : String(input.args.title),
            sql: input.args.sql === undefined ? undefined : String(input.args.sql),
            table: input.args.table === undefined ? undefined : String(input.args.table),
            kind: (input.args.kind === "chart" ? "chart" : "table") as "table" | "chart",
            chart: input.args.chart as DataChartSpec | undefined,
          },
          { signal: input.signal, timeoutMs: DATA_LIMITS.sqlTimeoutMs },
        );

        let artifactId: string | undefined;
        if (deps.artifacts && deps.prisma) {
          const slug =
            payload.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") || "data";
          const fileName = `${slug.slice(0, 48)}.althius-data.json`;
          const bytes = new TextEncoder().encode(JSON.stringify(payload));
          const attached = await attachWorkspaceFileToThread(
            {
              prisma: deps.prisma,
              artifacts: deps.artifacts,
              maxUploadSizeBytes: deps.maxUploadSizeBytes,
            },
            {
              spaceId: input.run.spaceId,
              userId: input.run.userId,
              botId: input.run.botId,
              groupId: input.groupId,
              runId: input.run.id,
              filePath: fileName,
              bytes,
              operationId: input.executionId,
              name: fileName,
              description: payload.title,
            },
          );
          artifactId = attached.artifactId;
          await input.publish(attached.block);
        }

        return {
          ok: true,
          ...(artifactId ? { artifactId } : {}),
          title: payload.title,
          kind: payload.kind,
          totalRows: payload.totalRows,
          shownRows: payload.rows.length,
          truncated: payload.truncated,
        };
      }

      case "data_export":
        return (await engine.exportFile(
          scope,
          {
            target: String(input.args.target ?? ""),
            path: String(input.args.path ?? ""),
            format: input.args.format as "csv" | "json" | undefined,
          },
          { signal: input.signal, timeoutMs: DATA_LIMITS.sqlTimeoutMs },
        )) as unknown as Record<string, unknown>;

      default:
        return { error: `Unknown data tool: ${input.name}` };
    }
  } catch (error) {
    if (error instanceof DataFailure) {
      return {
        error: error.message,
        code: error.code,
        ...(error.hint ? { hint: error.hint } : {}),
      };
    }
    throw error;
  }
}
