import * as z from "zod";

export const DATA_TOOL_NAMES = [
  "data_load",
  "data_describe",
  "data_sql",
  "data_show",
  "data_export",
] as const;
export type DataToolName = (typeof DATA_TOOL_NAMES)[number];

export const DATA_ARTIFACT_MIME_TYPE = "application/vnd.althius.data+json";
export const DATA_RESULTS_SCHEMA = "althius_results";

export const DATA_LIMITS = {
  sqlRowsDefault: 50,
  sqlRowsMax: 500,
  sqlBytesMax: 32 * 1024,
  describeBytesMax: 16 * 1024,
  describeColumnsMax: 50,
  sampleValues: 3,
  sampleChars: 40,
  chartMaxMarks: 10_000,
  sqlTimeoutMs: 60_000,
  exportBytesMax: 10 * 1024 * 1024,
} as const;

export const DataErrorCodeSchema = z.enum([
  "invalid_input",
  "source_not_found",
  "source_unsupported",
  "sql_error",
  "write_refused",
  "table_not_found",
  "spec_invalid",
  "output_too_large",
  "timeout",
  "cancelled",
  "engine_unavailable",
]);
export type DataErrorCode = z.infer<typeof DataErrorCodeSchema>;

export const DataColumnSchema = z.object({
  name: z.string(),
  type: z.string(),
  nullPct: z.number().min(0).max(100).optional(),
  approxUnique: z.number().int().nonnegative().optional(),
  min: z.string().nullable().optional(),
  max: z.string().nullable().optional(),
  sample: z.array(z.string()).optional(),
});
export type DataColumn = z.infer<typeof DataColumnSchema>;

export const DataChartSpecSchema = z.object({
  type: z.enum(["bar", "line", "pie"]),
  x: z.string().min(1).max(200),
  y: z.string().min(1).max(200).optional(),
  agg: z.enum(["count", "sum", "avg", "min", "max"]).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export type DataChartSpec = z.infer<typeof DataChartSpecSchema>;

export const DataCellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type DataCellValue = z.infer<typeof DataCellValueSchema>;

export const DataArtifactPayloadSchema = z.object({
  version: z.literal(1),
  title: z.string().min(1).max(200),
  kind: z.enum(["table", "chart"]),
  sql: z.string().max(100_000).optional(),
  columns: z.array(DataColumnSchema),
  rows: z.array(z.record(z.string(), DataCellValueSchema)),
  totalRows: z.number().int().nonnegative(),
  truncated: z.boolean(),
  chart: DataChartSpecSchema.optional(),
});
export type DataArtifactPayload = z.infer<typeof DataArtifactPayloadSchema>;
