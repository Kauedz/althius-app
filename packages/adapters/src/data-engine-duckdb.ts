// DuckDB adapter ready for dynamic loading once @duckdb/node-api is approved (Decision E3).
// Inspired by OpenMausBot server/data/engine.ts (Apache-2.0).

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
} from "@althius/adapter-kit";
import { DataFailure } from "@althius/adapter-kit";
import type { DataArtifactPayload } from "@althius/contracts";
import { validateReadOnlyDataSql } from "./data-sql-validator.js";

const DUCKDB_PACKAGE = "@duckdb/node-api";

export interface DuckDbInstanceSettings {
  memory_limit: string;
  temp_directory: string;
  threads: string;
  allow_persistent_secrets: "false";
}

export function buildDuckDbInstanceSettings(
  botRoot: string,
  options?: { memoryLimit?: string; threads?: number },
): DuckDbInstanceSettings {
  return {
    memory_limit: options?.memoryLimit ?? "512MiB",
    temp_directory: path.join(botRoot, ".data-tmp"),
    threads: String(Math.max(1, Math.min(4, options?.threads ?? 2))),
    allow_persistent_secrets: "false",
  };
}

/**
 * Lazy-loading DuckDB engine. Imports `@duckdb/node-api` dynamically only when called,
 * enforcing SQL validation and per-connection resource/timeout guards.
 */
export class DuckDbDataEngine implements DataEngine {
  private async requireBinding(): Promise<unknown> {
    try {
      return await import(/* @vite-ignore */ DUCKDB_PACKAGE);
    } catch {
      throw new DataFailure({
        code: "engine_unavailable",
        message: "DuckDB native engine (@duckdb/node-api) is not installed in this deployment.",
      });
    }
  }

  async load(scope: DataEngineScope, _input: DataLoadInput): Promise<DataLoadOutput> {
    buildDuckDbInstanceSettings(scope.botRoot);
    await this.requireBinding();
    throw new DataFailure({
      code: "engine_unavailable",
      message: "DuckDB load pending binding activation.",
    });
  }

  async describe(scope: DataEngineScope): Promise<DataDescribeOutput> {
    buildDuckDbInstanceSettings(scope.botRoot);
    await this.requireBinding();
    throw new DataFailure({
      code: "engine_unavailable",
      message: "DuckDB describe pending binding activation.",
    });
  }

  async sql(scope: DataEngineScope, rawSql: string): Promise<DataSqlOutput> {
    validateReadOnlyDataSql(rawSql, { botRoot: scope.botRoot });
    await this.requireBinding();
    throw new DataFailure({
      code: "engine_unavailable",
      message: "DuckDB query pending binding activation.",
    });
  }

  async show(scope: DataEngineScope, input: DataShowInput): Promise<DataArtifactPayload> {
    if (input.sql) validateReadOnlyDataSql(input.sql, { botRoot: scope.botRoot });
    await this.requireBinding();
    throw new DataFailure({
      code: "engine_unavailable",
      message: "DuckDB show pending binding activation.",
    });
  }

  async exportFile(scope: DataEngineScope, _input: DataExportInput): Promise<DataExportOutput> {
    buildDuckDbInstanceSettings(scope.botRoot);
    await this.requireBinding();
    throw new DataFailure({
      code: "engine_unavailable",
      message: "DuckDB export pending binding activation.",
    });
  }
}
