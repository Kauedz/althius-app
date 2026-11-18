import type { Account, Contact, ImportRow } from "@althius/contracts";
import { ACCOUNT_IMPORT_MAX_ROWS } from "@althius/contracts";

export type ImportProblem = "empty-file" | "missing-name-column" | "too-many-rows";

export const ACCOUNTS_CSV_HEADER = [
  "Company",
  "Website",
  "Segment",
  "Fit",
  "Hot signals",
  "Last signal",
  "Contact",
  "Role",
  "Email",
  "Phone",
  "LinkedIn",
] as const;

export const FORMULA_START = /^[=+\-@\t\r]/;

const IMPORT_HEADERS = {
  name: ["empresa", "nome", "company", "name"],
  domain: ["site", "dominio", "domain", "website"],
  segment: ["segmento", "segment"],
  fit: ["fit", "aderencia"],
  contactName: ["contato", "contact", "nome do contato", "contact name"],
  contactRole: ["cargo", "role", "contact role"],
  contactEmail: ["email", "e-mail", "contact email"],
  contactPhone: ["telefone", "phone", "celular", "contact phone"],
  contactLinkedin: ["linkedin", "contact linkedin"],
} as const;

export function neutralizeFormulaCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

export function csvEscapeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const neutralized = neutralizeFormulaCell(String(value));
  return /[",\r\n]/.test(neutralized) ? `"${neutralized.replaceAll('"', '""')}"` : neutralized;
}

export function accountCsvRow(
  account: Account | undefined,
  contact: Contact | undefined,
): string[] {
  return [
    account?.name ?? "",
    account?.domain ?? "",
    account?.segment ?? "",
    account?.fit ?? "",
    account ? String(account.hotSignals) : "",
    account?.lastSignal?.phrase ?? "",
    contact?.name ?? "",
    contact?.role ?? "",
    contact?.email ?? "",
    contact?.phone ?? "",
    contact?.linkedinUrl ?? "",
  ];
}

function accountCsvLine(account: Account | undefined, contact: Contact | undefined): string {
  return accountCsvRow(account, contact).map(csvEscapeCell).join(",");
}

/**
 * The accounts as CSV, header first, lines separated by CRLF. A company with people takes one line for each of them,
 * so the file imports back with the people under their company; one without people takes a single line.
 */
export function accountsToCsv(accounts: Account[], contacts: readonly Contact[] = []): string {
  const byAccount = new Map<string, Contact[]>();
  for (const contact of contacts) {
    byAccount.set(contact.accountId, [...(byAccount.get(contact.accountId) ?? []), contact]);
  }
  const lines = accounts.flatMap((account) => {
    const people = byAccount.get(account.id) ?? [];
    return people.length > 0
      ? people.map((contact) => accountCsvLine(account, contact))
      : [accountCsvLine(account, undefined)];
  });
  return [ACCOUNTS_CSV_HEADER.join(","), ...lines].join("\r\n");
}

/** The contacts as CSV in the same columns, each with the data of its company. */
export function contactsToCsv(contacts: readonly Contact[], accounts: readonly Account[]): string {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const lines = contacts.map((contact) => accountCsvLine(byId.get(contact.accountId), contact));
  return [ACCOUNTS_CSV_HEADER.join(","), ...lines].join("\r\n");
}

/** The apostrophe an export puts before a cell that starts like a formula is not part of the value. */
export function unquoteFormulaCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

function foldHeader(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function detectCsvDelimiter(firstLine: string): string {
  const semicolons = firstLine.split(";").length;
  const commas = firstLine.split(",").length;
  return semicolons > commas ? ";" : ",";
}

/** Splits the text into records of fields, honouring quotes, doubled quotes and line breaks inside them. */
export function parseCsvRecords(text: string, delimiter?: string): string[][] {
  const normalized = text.replace(/^\ufeff/, "");
  if (normalized.trim() === "") return [];
  const sep = delimiter ?? detectCsvDelimiter(normalized.split(/\r?\n/, 1)[0] ?? "");
  const out: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i];
    if (quoted) {
      if (char === '"' && normalized[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === sep) {
      record.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && normalized[i + 1] === "\n") i += 1;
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

function fitOf(value: string): ImportRow["fit"] {
  const folded = foldHeader(value).replace(/[_-]/g, " ");
  if (folded === "fit") return "fit";
  if (folded === "nao fit" || folded === "not fit") return "not_fit";
  return undefined;
}

/** Maps already-split rows (first row is header) into `ImportRow[]`. */
export function parseAccountTableRows(tableRows: readonly (readonly string[])[]): {
  rows: ImportRow[];
  problems: ImportProblem[];
} {
  if (tableRows.length === 0) return { rows: [], problems: ["empty-file"] };
  const [header, ...lines] = tableRows;
  const columns = (header ?? []).map(foldHeader);
  const at = (names: readonly string[]) => columns.findIndex((column) => names.includes(column));
  const nameAt = at(IMPORT_HEADERS.name);
  if (nameAt < 0) return { rows: [], problems: ["missing-name-column"] };
  if (lines.length > ACCOUNT_IMPORT_MAX_ROWS) return { rows: [], problems: ["too-many-rows"] };
  const domainAt = at(IMPORT_HEADERS.domain);
  const segmentAt = at(IMPORT_HEADERS.segment);
  const fitAt = at(IMPORT_HEADERS.fit);
  const contactAt = {
    contactName: at(IMPORT_HEADERS.contactName),
    contactRole: at(IMPORT_HEADERS.contactRole),
    contactEmail: at(IMPORT_HEADERS.contactEmail),
    contactPhone: at(IMPORT_HEADERS.contactPhone),
    contactLinkedin: at(IMPORT_HEADERS.contactLinkedin),
  } as const;
  const rows = lines.map((line) => {
    const get = (index: number) =>
      index < 0 ? "" : unquoteFormulaCell((line[index] ?? "").trim());
    const fit = fitOf(get(fitAt));
    const people = (Object.keys(contactAt) as (keyof typeof contactAt)[]).flatMap((key) => {
      const value = get(contactAt[key]);
      return value ? [[key, value] as const] : [];
    });
    return {
      name: get(nameAt),
      ...(get(domainAt) ? { domain: get(domainAt) } : {}),
      ...(get(segmentAt) ? { segment: get(segmentAt) } : {}),
      ...(fit ? { fit } : {}),
      ...Object.fromEntries(people),
    };
  });
  return { rows, problems: [] };
}

/**
 * Reads an accounts file: Company, Website, Segment and Fit columns and, for the people under each company, Contact,
 * Role, Email, Phone and LinkedIn, in English or Portuguese. A company that repeats on several lines is one account.
 */
export function parseAccountsCsv(input: string): { rows: ImportRow[]; problems: ImportProblem[] } {
  const text = input.replace(/^\ufeff/, "");
  if (text.trim() === "") return { rows: [], problems: ["empty-file"] };
  return parseAccountTableRows(parseCsvRecords(text));
}
