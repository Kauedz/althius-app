// SQL lexical validator and workspace path confinement inspired by OpenMausBot server/data/sql-statements.ts (Apache-2.0).

import { existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { DataFailure } from "@althius/adapter-kit";

export interface SqlToken {
  kind: "word" | "ident" | "punct" | "block" | "literal";
  text: string;
  raw: string;
  literalValue?: string;
}

const ALLOWED_LEADING_VERBS = new Set(["SELECT", "WITH", "DESCRIBE", "DESC", "SUMMARIZE", "SHOW"]);

const FORBIDDEN_KEYWORDS = new Set([
  "COPY",
  "ATTACH",
  "DETACH",
  "INSTALL",
  "LOAD",
  "PRAGMA",
  "SET",
  "RESET",
  "CALL",
  "EXPORT",
  "IMPORT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "DROP",
  "ALTER",
  "TRUNCATE",
  "CREATE",
  "REPLACE",
  "VACUUM",
  "CHECKPOINT",
  "FORCE",
  "SECRET",
  "SECRETS",
]);

const REMOTE_SCHEME = /^(?:https?|s3|gs|az|hf|file):\/\//i;
const STRING_CONTINUES = /[ \t\f]*(?:--[^\n\r]*)?[\n\r](?:[ \t\n\r\f]|--[^\n\r]*[\n\r])*'/y;

function blockCommentEnd(sql: string, start: number): number {
  let depth = 0;
  for (let i = start; i < sql.length - 1; ) {
    if (sql[i] === "/" && sql[i + 1] === "*") {
      depth++;
      i += 2;
      continue;
    }
    if (sql[i] === "*" && sql[i + 1] === "/") {
      depth--;
      i += 2;
      if (!depth) return i;
      continue;
    }
    i++;
  }
  throw new DataFailure({ code: "invalid_input", message: "Unterminated comment." });
}

function literalEnd(sql: string, quote: number, escapes: boolean): number {
  for (let j = quote + 1; j < sql.length; j++) {
    if (escapes && sql[j] === "\\") {
      j++;
      continue;
    }
    if (sql[j] !== "'") continue;
    if (sql[j + 1] === "'") {
      j++;
      continue;
    }
    STRING_CONTINUES.lastIndex = j + 1;
    if (!STRING_CONTINUES.test(sql)) return j + 1;
    j = STRING_CONTINUES.lastIndex - 1;
  }
  throw new DataFailure({ code: "invalid_input", message: "Unterminated string literal." });
}

function stringEnd(sql: string, quote: number): number {
  if (!/[eE]/.test(sql[quote - 1] ?? "")) return literalEnd(sql, quote, false);
  const before = sql[quote - 2] ?? "";
  if (!/[0-9]/.test(before)) return literalEnd(sql, quote, !/[A-Za-z_$\u0080-\uffff]/.test(before));
  const end = literalEnd(sql, quote, false);
  if (end !== literalEnd(sql, quote, true)) {
    throw new DataFailure({
      code: "invalid_input",
      message: "Put a space before E'...' so the string parses unambiguously.",
    });
  }
  return end;
}

/**
 * Ensures the SQL contains a single statement, handling comments, nested block comments,
 * dollar-quoted strings, and double-quoted identifiers cleanly.
 */
export function tokenizeSingleStatement(sql: string): { tokens: SqlToken[]; end: number } {
  const tokens: SqlToken[] = [];
  let statements = 1;
  let ended = false;
  let i = 0;
  const n = sql.length;
  let end = n;

  while (i < n) {
    const ch = sql[i]!;
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      const lineEnd = sql.slice(i).search(/[\n\r]/);
      i = lineEnd === -1 ? n : i + lineEnd + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i = blockCommentEnd(sql, i);
      continue;
    }
    if (ch === ";") {
      end = Math.min(end, i);
      ended = true;
      i++;
      continue;
    }
    if (ended && /\S/.test(ch)) {
      statements++;
      ended = false;
    }
    if (ch === "'") {
      const nextIdx = stringEnd(sql, i);
      const rawLiteral = sql.slice(i + 1, nextIdx - 1).replaceAll("''", "'");
      tokens.push({
        kind: "literal",
        text: "'...'",
        raw: sql.slice(i, nextIdx),
        literalValue: rawLiteral,
      });
      i = nextIdx;
      continue;
    }
    if (ch === "$") {
      const delimiter = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;
      delimiter.lastIndex = i;
      const open = delimiter.exec(sql)?.[0];
      if (open) {
        const close = sql.indexOf(open, i + open.length);
        if (close === -1) {
          throw new DataFailure({
            code: "invalid_input",
            message: "Unterminated dollar-quoted string.",
          });
        }
        tokens.push({
          kind: "literal",
          text: "'...'",
          raw: sql.slice(i, close + open.length),
          literalValue: sql.slice(i + open.length, close),
        });
        i = close + open.length;
        continue;
      }
    }
    if (ch === '"') {
      let j = i + 1;
      for (;;) {
        const q = sql.indexOf('"', j);
        if (q === -1) {
          throw new DataFailure({
            code: "invalid_input",
            message: "Unterminated quoted identifier.",
          });
        }
        if (sql[q + 1] === '"') {
          j = q + 2;
          continue;
        }
        j = q + 1;
        break;
      }
      tokens.push({ kind: "ident", text: sql.slice(i, j), raw: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ kind: "block", text: ch, raw: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_\u0080-\uffff]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$.\u0080-\uffff]/.test(sql[j]!)) j++;
      const raw = sql.slice(i, j);
      tokens.push({ kind: "word", text: raw.toUpperCase(), raw });
      i = j;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "punct", text: ",", raw: "," });
      i++;
      continue;
    }
    i++;
  }

  if (statements > 1) {
    throw new DataFailure({
      code: "write_refused",
      message: "Only one SQL statement per call is permitted.",
    });
  }
  return { tokens, end };
}

/** Confines a candidate file path strictly inside `botRoot`, rejecting traversals and symlinks escaping it. */
export function resolveBotDataPath(botRoot: string, candidate: string): string {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes("\0") || REMOTE_SCHEME.test(trimmed)) {
    throw new DataFailure({
      code: "write_refused",
      message: "Only relative paths inside this assistant's folder are permitted.",
    });
  }
  if (path.isAbsolute(trimmed) || path.win32.isAbsolute(trimmed)) {
    throw new DataFailure({
      code: "write_refused",
      message: "Absolute paths outside the assistant's folder are forbidden.",
    });
  }
  const normalized = trimmed.replaceAll("\\", "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((seg) => seg === "." || seg === "..")) {
    throw new DataFailure({
      code: "write_refused",
      message: "Path escapes the assistant workspace folder.",
    });
  }

  const rootResolved = existsSync(botRoot) ? realpathSync(botRoot) : path.resolve(botRoot);
  const resolved = path.resolve(rootResolved, ...segments);
  const rel = path.relative(rootResolved, resolved).replaceAll("\\", "/");
  if (!rel || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) {
    throw new DataFailure({
      code: "write_refused",
      message: "Path escapes the assistant workspace folder.",
    });
  }

  // Check symlinks at existing segments
  let probe = rootResolved;
  for (const segment of segments) {
    probe = path.join(probe, segment);
    if (!existsSync(probe)) break;
    const stat = lstatSync(probe);
    if (stat.isSymbolicLink()) {
      const targetReal = realpathSync(probe);
      const targetRel = path.relative(rootResolved, targetReal).replaceAll("\\", "/");
      if (targetRel === ".." || targetRel.startsWith("../") || path.isAbsolute(targetRel)) {
        throw new DataFailure({
          code: "write_refused",
          message: "Symlink points outside the assistant workspace folder.",
        });
      }
    }
  }

  return resolved;
}

function isFileReaderFunction(wordUpper: string): boolean {
  return (
    wordUpper.startsWith("READ_") ||
    wordUpper.endsWith("_SCAN") ||
    wordUpper === "GLOB" ||
    wordUpper === "ST_READ"
  );
}

/** Validates read-only single-statement DuckDB SQL and confines any inline file-reader functions to `botRoot`. */
export function validateReadOnlyDataSql(
  sql: string,
  options: { botRoot: string },
): { normalizedSql: string; verb: string } {
  const trimmed = sql.trim();
  if (!trimmed) {
    throw new DataFailure({ code: "invalid_input", message: "SQL statement cannot be empty." });
  }
  const { tokens, end } = tokenizeSingleStatement(trimmed);
  const firstWord = tokens.find((token) => token.kind === "word");
  if (!firstWord || !ALLOWED_LEADING_VERBS.has(firstWord.text)) {
    throw new DataFailure({
      code: "write_refused",
      message: "Only read-only SELECT, WITH, DESCRIBE, SUMMARIZE, or SHOW statements are allowed.",
    });
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.kind === "word" && FORBIDDEN_KEYWORDS.has(tok.text)) {
      throw new DataFailure({
        code: "write_refused",
        message: `Forbidden SQL keyword "${tok.text}". Use data_load / data_export instead.`,
      });
    }
    if (tok.kind === "word" && isFileReaderFunction(tok.text)) {
      // Find first literal argument immediately inside parentheses
      const nextTok = tokens[i + 1];
      const argTok = tokens[i + 2];
      if (nextTok?.text !== "(" || argTok?.kind !== "literal" || !argTok.literalValue) {
        throw new DataFailure({
          code: "write_refused",
          message: `${tok.text} requires a static path inside the assistant folder.`,
        });
      }
      resolveBotDataPath(options.botRoot, argTok.literalValue);
    }
  }

  return { normalizedSql: trimmed.slice(0, end).trim(), verb: firstWord.text };
}
