import type { ImportRow } from "@althius/contracts";
import { ACCOUNT_IMPORT_MAX_ROWS } from "@althius/contracts";

export type ImportProblem = "empty-file" | "missing-name-column" | "too-many-rows";

const HEADERS = {
  name: ["empresa", "nome", "company", "name"],
  domain: ["site", "dominio", "domain", "website"],
  segment: ["segmento", "segment"],
  fit: ["fit", "aderencia"],
} as const;

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** Splits the text into records of fields, honouring quotes, doubled quotes and line breaks inside them. */
function records(text: string, delimiter: string): string[][] {
  const out: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      record.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      record.push(field);
      field = "";
      if (record.some((value) => value.trim() !== "")) out.push(record);
      record = [];
    } else field += char;
  }
  record.push(field);
  if (record.some((value) => value.trim() !== "")) out.push(record);
  return out;
}

function delimiterOf(firstLine: string): string {
  const semicolons = firstLine.split(";").length;
  const commas = firstLine.split(",").length;
  return semicolons > commas ? ";" : ",";
}

function fitOf(value: string): ImportRow["fit"] {
  const folded = fold(value).replace(/[_-]/g, " ");
  if (folded === "fit") return "fit";
  if (folded === "nao fit" || folded === "not fit") return "not_fit";
  return undefined;
}

/** Reads an accounts file: Company, Website, Segment and Fit columns, in English or Portuguese. */
export function parseAccountsCsv(input: string): { rows: ImportRow[]; problems: ImportProblem[] } {
  const text = input.replace(/^﻿/, "");
  if (text.trim() === "") return { rows: [], problems: ["empty-file"] };
  const delimiter = delimiterOf(text.split(/\r?\n/, 1)[0] ?? "");
  const [header, ...lines] = records(text, delimiter);
  const columns = (header ?? []).map(fold);
  const at = (names: readonly string[]) => columns.findIndex((column) => names.includes(column));
  const nameAt = at(HEADERS.name);
  if (nameAt < 0) return { rows: [], problems: ["missing-name-column"] };
  if (lines.length > ACCOUNT_IMPORT_MAX_ROWS) return { rows: [], problems: ["too-many-rows"] };
  const domainAt = at(HEADERS.domain);
  const segmentAt = at(HEADERS.segment);
  const fitAt = at(HEADERS.fit);
  const rows = lines.map((line) => {
    const get = (index: number) => (index < 0 ? "" : (line[index] ?? "").trim());
    const fit = fitOf(get(fitAt));
    return {
      name: get(nameAt),
      ...(get(domainAt) ? { domain: get(domainAt) } : {}),
      ...(get(segmentAt) ? { segment: get(segmentAt) } : {}),
      ...(fit ? { fit } : {}),
    };
  });
  return { rows, problems: [] };
}
