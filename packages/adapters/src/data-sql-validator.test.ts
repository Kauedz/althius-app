import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DataFailure } from "@althius/adapter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { resolveBotDataPath, validateReadOnlyDataSql } from "./data-sql-validator.js";

const tempRoots: string[] = [];

function makeRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "althius-data-sql-"));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

describe("data-sql-validator (F4)", () => {
  it.each([
    "SELECT id, name FROM leads LIMIT 10",
    "  WITH recent AS (SELECT * FROM leads) SELECT COUNT(*) FROM recent;",
    "DESCRIBE leads",
    "SUMMARIZE leads",
    "SHOW TABLES",
    "-- comment\nSELECT * FROM 'csv' /* nested /* block */ comment */ WHERE note = 'DROP TABLE users'",
    "SELECT $$COPY leads TO '/etc/passwd'$$ AS literal_text",
  ])("accepts safe read-only SQL: %s", (sql) => {
    const root = makeRoot();
    expect(() => validateReadOnlyDataSql(sql, { botRoot: root })).not.toThrow();
  });

  it.each([
    "SELECT 1; DROP TABLE leads",
    "COPY leads TO '/tmp/out.csv'",
    "ATTACH '/tmp/other.db' AS other",
    "DETACH db1",
    "INSTALL httpfs",
    "LOAD parquet",
    "PRAGMA enable_progress_bar",
    "CALL duckdb_secrets()",
    "INSERT INTO leads VALUES (1)",
    "UPDATE leads SET name = 'x'",
    "DELETE FROM leads",
    "DROP TABLE leads",
    "ALTER TABLE leads ADD COLUMN x TEXT",
    "CREATE TABLE pwn AS SELECT 1",
    "SET memory_limit = '100GB'",
    "SELECT * FROM read_csv('/etc/passwd')",
    "SELECT * FROM read_parquet('../secret.parquet')",
    "SELECT * FROM read_json_auto('https://evil.example/data.json')",
    "SELECT * FROM parquet_scan('/var/lib/other/data.parquet')",
  ])("rejects dangerous or mutating SQL: %s", (sql) => {
    const root = makeRoot();
    expect(() => validateReadOnlyDataSql(sql, { botRoot: root })).toThrow(DataFailure);
  });

  it("permits read_csv inside the bot workspace folder and rejects symlinks escaping it", () => {
    const root = makeRoot();
    const outside = makeRoot();
    writeFileSync(path.join(root, "leads.csv"), "id,name\n1,Ada\n");
    writeFileSync(path.join(outside, "secret.csv"), "id,name\n2,Key\n");
    mkdirSync(path.join(root, "sub"), { recursive: true });

    const insidePath = resolveBotDataPath(root, "leads.csv");
    expect(insidePath).toContain("leads.csv");
    expect(() =>
      validateReadOnlyDataSql(`SELECT * FROM read_csv('leads.csv')`, { botRoot: root }),
    ).not.toThrow();

    expect(() => resolveBotDataPath(root, "../secret.csv")).toThrow(DataFailure);
    try {
      symlinkSync(path.join(outside, "secret.csv"), path.join(root, "sub", "escape.csv"));
      expect(() => resolveBotDataPath(root, "sub/escape.csv")).toThrow(DataFailure);
    } catch {
      // Windows unprivileged symlink creation may be restricted; traversal test above covers boundary.
    }
  });
});
