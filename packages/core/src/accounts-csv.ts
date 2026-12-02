import type { Account, AccountImportCounts, Contact, ImportRow } from "@althius/contracts";
import {
  ACCOUNT_IMPORT_MAX_ROWS,
  ACCOUNT_NAME_MAX_LENGTH,
  ACCOUNT_SEGMENT_MAX_LENGTH,
  normalizeCnpj,
  normalizeDomain,
} from "@althius/contracts";

export type ImportProblem = "empty-file" | "missing-name-column" | "too-many-rows";
export type JsonImportProblem = ImportProblem | "invalid-json";

export type JsonImportRejected = {
  row: number;
  reason: string;
  source?: string | undefined;
  cnpj?: string | undefined;
};

export type JsonBatchSource =
  | string
  | {
      name?: string | undefined;
      text?: string | undefined;
      data?: unknown;
    };

export type ParsedJsonAccountsBatch = {
  rows: ImportRow[];
  cnpjs: string[];
  counts: AccountImportCounts;
  rejected: JsonImportRejected[];
  problems: JsonImportProblem[];
  sourcesProcessed: number;
};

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

export const ACCOUNTS_IMPORT_TEMPLATE_COLUMNS = [
  "empresa",
  "cnpj",
  "site",
  "segmento",
  "uf",
  "cidade",
  "contato_nome",
  "contato_cargo",
  "contato_email",
  "contato_whatsapp",
  "contato_linkedin",
] as const;

/** Ready-to-fill CSV template with account + nested contact columns (supports B2B with CNPJ and B2C without CNPJ). */
export function buildAccountsImportTemplateCsv(): string {
  const sampleRows: string[][] = [
    [
      "Exemplo Logistica LTDA",
      "00.000.000/0001-91",
      "exemplologistica.com.br",
      "Logistica e transporte",
      "SP",
      "Sao Paulo",
      "Ana Silva",
      "Diretora Comercial",
      "ana@exemplologistica.com.br",
      "+55 11 99999-0001",
      "https://linkedin.com/in/exemplo-ana-silva",
    ],
    [
      "Clinica Exemplo (B2C)",
      "",
      "clinicaexemplo.com.br",
      "Saude",
      "RJ",
      "Rio de Janeiro",
      "Carlos Souza",
      "Socio",
      "carlos@clinicaexemplo.com.br",
      "+55 21 98888-0002",
      "",
    ],
  ];
  return [
    ACCOUNTS_IMPORT_TEMPLATE_COLUMNS.join(","),
    ...sampleRows.map((row) => row.map(csvEscapeCell).join(",")),
  ].join("\r\n");
}

const IMPORT_HEADERS = {
  name: ["empresa", "nome", "company", "name", "razao social", "nome fantasia"],
  cnpj: ["cnpj", "legal identifier", "legal_identifier", "documento", "cpf cnpj"],
  domain: ["site", "dominio", "domain", "website"],
  segment: ["segmento", "segment"],
  state: ["uf", "estado", "state"],
  city: ["cidade", "municipio", "city"],
  fit: ["fit", "aderencia"],
  contactName: [
    "contato",
    "contact",
    "nome do contato",
    "contact name",
    "contato_nome",
    "nome_contato",
  ],
  contactRole: ["cargo", "role", "contact role", "contato_cargo", "cargo_contato"],
  contactEmail: ["email", "e-mail", "contact email", "contato_email", "email_contato"],
  contactPhone: [
    "telefone",
    "phone",
    "celular",
    "whatsapp",
    "contact phone",
    "contato_whatsapp",
    "contato_telefone",
    "fone",
  ],
  contactLinkedin: ["linkedin", "contact linkedin", "contato_linkedin", "linkedin_contato"],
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
  const cnpjAt = at(IMPORT_HEADERS.cnpj);
  const domainAt = at(IMPORT_HEADERS.domain);
  const segmentAt = at(IMPORT_HEADERS.segment);
  const stateAt = at(IMPORT_HEADERS.state);
  const cityAt = at(IMPORT_HEADERS.city);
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
    const rawCnpj = get(cnpjAt);
    const normalizedCnpj = rawCnpj ? (normalizeCnpj(rawCnpj) ?? rawCnpj) : "";
    const rawState = get(stateAt).toUpperCase();
    const state = /^[A-Z]{2}$/.test(rawState) ? rawState : "";
    const city = get(cityAt);
    const people = (Object.keys(contactAt) as (keyof typeof contactAt)[]).flatMap((key) => {
      const value = get(contactAt[key]);
      return value ? [[key, value] as const] : [];
    });
    return {
      name: get(nameAt),
      ...(normalizedCnpj ? { cnpj: normalizedCnpj } : {}),
      ...(get(domainAt) ? { domain: get(domainAt) } : {}),
      ...(get(segmentAt) ? { segment: get(segmentAt) } : {}),
      ...(state ? { state } : {}),
      ...(city ? { city } : {}),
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

const JSON_COLLECTION_KEYS = new Set([
  "companies",
  "empresas",
  "accounts",
  "contas",
  "items",
  "data",
  "results",
  "resultados",
  "records",
  "rows",
  "leads",
  "candidates",
  "estabelecimentos",
  "list",
  "entries",
  "values",
]);

const JSON_CNPJ_KEYS = new Set([
  "cnpj",
  "legalidentifier",
  "documento",
  "document",
  "taxid",
  "cpfcnpj",
  "nrcnpj",
  "numerocnpj",
  "cnpjcompleto",
  "cnpjestabelecimento",
]);

const JSON_NAME_KEYS = [
  "name",
  "nome",
  "company",
  "companyname",
  "empresa",
  "nomefantasia",
  "tradename",
  "fantasia",
  "razaosocial",
  "legalname",
  "title",
] as const;

const JSON_DOMAIN_KEYS = ["domain", "site", "website", "dominio", "url", "homepage"] as const;

const JSON_SEGMENT_KEYS = [
  "segment",
  "segmento",
  "industry",
  "setor",
  "cnaefiscaldescricao",
  "mainactivity",
  "atividadeprincipal",
  "category",
  "categoria",
] as const;

const JSON_CITY_KEYS = ["city", "cidade", "municipio"] as const;
const JSON_STATE_KEYS = ["state", "uf", "estado"] as const;
const JSON_SIZE_KEYS = ["size", "porte", "tamanho"] as const;
const JSON_FIT_KEYS = ["fit", "aderencia"] as const;
const JSON_NESTED_COMPANY_KEYS = [
  "empresa",
  "company",
  "cadastro",
  "registry",
  "estabelecimento",
  "location",
  "endereco",
  "address",
  "dados",
] as const;

function compactKey(key: string): string {
  return foldHeader(key).replace(/[^a-z0-9]/g, "");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizedEntries(record: Record<string, unknown>): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    const k = compactKey(key);
    if (!map.has(k)) map.set(k, value);
  }
  return map;
}

function readFirstString(
  entries: Map<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = entries.get(key);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function readNestedString(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  const direct = readFirstString(normalizedEntries(record), keys);
  if (direct) return direct;
  const entries = normalizedEntries(record);
  for (const nestedKey of JSON_NESTED_COMPANY_KEYS) {
    const nested = entries.get(nestedKey);
    if (!isPlainRecord(nested)) continue;
    const found = readFirstString(normalizedEntries(nested), keys);
    if (found) return found;
  }
  return undefined;
}

/** Extracts a raw CNPJ candidate and normalizes/validates it to 14 digits when valid. */
export function normalizeJsonCnpjCandidate(raw: unknown): {
  present: boolean;
  rawText?: string;
  normalized: string | null;
} {
  if (raw === null || raw === undefined) return { present: false, normalized: null };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw <= 0) {
      return { present: true, rawText: String(raw), normalized: null };
    }
    const text = String(raw);
    const candidate = text.length <= 14 ? text.padStart(14, "0") : text;
    return { present: true, rawText: text, normalized: normalizeCnpj(candidate) };
  }
  if (typeof raw !== "string") {
    return { present: true, rawText: String(raw), normalized: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { present: false, normalized: null };
  const direct = normalizeCnpj(trimmed);
  if (direct) return { present: true, rawText: trimmed, normalized: direct };
  const match = trimmed.match(/(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/);
  if (match?.[1]) {
    const extracted = normalizeCnpj(match[1]);
    if (extracted) return { present: true, rawText: trimmed, normalized: extracted };
  }
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length === 14) {
    return { present: true, rawText: trimmed, normalized: normalizeCnpj(digitsOnly) };
  }
  return { present: true, rawText: trimmed, normalized: null };
}

function extractCnpjFromRecord(
  record: Record<string, unknown>,
  fallbackKey?: string,
): { present: boolean; rawText?: string; normalized: string | null } {
  const entries = normalizedEntries(record);
  for (const key of JSON_CNPJ_KEYS) {
    if (entries.has(key)) {
      const checked = normalizeJsonCnpjCandidate(entries.get(key));
      if (checked.present) return checked;
    }
  }
  const basico = entries.get("cnpjbasico");
  const ordem = entries.get("cnpjordem");
  const dv = entries.get("cnpjdv");
  if (basico !== undefined && ordem !== undefined && dv !== undefined) {
    const joined = `${String(basico).replace(/\D/g, "").padStart(8, "0")}${String(ordem).replace(/\D/g, "").padStart(4, "0")}${String(dv).replace(/\D/g, "").padStart(2, "0")}`;
    return normalizeJsonCnpjCandidate(joined);
  }
  for (const nestedKey of JSON_NESTED_COMPANY_KEYS) {
    const nested = entries.get(nestedKey);
    if (!isPlainRecord(nested)) continue;
    const nestedEntries = normalizedEntries(nested);
    for (const key of JSON_CNPJ_KEYS) {
      if (nestedEntries.has(key)) {
        const checked = normalizeJsonCnpjCandidate(nestedEntries.get(key));
        if (checked.present) return checked;
      }
    }
    const nestedBasico = nestedEntries.get("cnpjbasico");
    const nestedOrdem = nestedEntries.get("cnpjordem");
    const nestedDv = nestedEntries.get("cnpjdv");
    if (nestedBasico !== undefined && nestedOrdem !== undefined && nestedDv !== undefined) {
      const joined = `${String(nestedBasico).replace(/\D/g, "").padStart(8, "0")}${String(nestedOrdem).replace(/\D/g, "").padStart(4, "0")}${String(nestedDv).replace(/\D/g, "").padStart(2, "0")}`;
      return normalizeJsonCnpjCandidate(joined);
    }
  }
  if (fallbackKey) {
    const fromKey = normalizeJsonCnpjCandidate(fallbackKey);
    if (fromKey.normalized) return fromKey;
  }
  return { present: false, normalized: null };
}

type RawJsonItem = {
  record: Record<string, unknown> | null;
  primitive?: string | number | undefined;
  fallbackKey?: string | undefined;
};

function looksLikeCompanyRecord(record: Record<string, unknown>): boolean {
  const entries = normalizedEntries(record);
  for (const key of JSON_CNPJ_KEYS) {
    if (entries.has(key)) return true;
  }
  if (entries.has("cnpjbasico") && entries.has("cnpjordem") && entries.has("cnpjdv")) return true;
  for (const key of JSON_NAME_KEYS) {
    const value = entries.get(key);
    if (typeof value === "string" && value.trim()) return true;
  }
  return false;
}

function extractRawItemsFromJsonValue(value: unknown, depth = 0): RawJsonItem[] {
  if (depth > 6 || value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    const items: RawJsonItem[] = [];
    for (const element of value) {
      if (isPlainRecord(element)) {
        items.push({ record: element });
      } else if (typeof element === "string" || typeof element === "number") {
        items.push({ record: null, primitive: element });
      } else if (Array.isArray(element)) {
        items.push(...extractRawItemsFromJsonValue(element, depth + 1));
      }
    }
    return items;
  }
  if (!isPlainRecord(value)) return [];

  const entries = Object.entries(value);
  for (const [key, child] of entries) {
    if (!JSON_COLLECTION_KEYS.has(compactKey(key))) continue;
    if (Array.isArray(child)) {
      return extractRawItemsFromJsonValue(child, depth + 1);
    }
    if (isPlainRecord(child)) {
      const nested = extractRawItemsFromJsonValue(child, depth + 1);
      if (nested.length > 0) return nested;
    }
  }

  if (looksLikeCompanyRecord(value)) {
    return [{ record: value }];
  }

  // Handle maps keyed by CNPJ or company id: { "11222333000181": { "nome": "Acme" } }
  const mapEntries = entries.filter(([, child]) => isPlainRecord(child));
  if (
    mapEntries.length > 0 &&
    mapEntries.length === entries.length &&
    mapEntries.some(
      ([k, child]) =>
        Boolean(normalizeJsonCnpjCandidate(k).normalized) ||
        looksLikeCompanyRecord(child as Record<string, unknown>),
    )
  ) {
    return mapEntries.map(([k, child]) => ({
      record: child as Record<string, unknown>,
      fallbackKey: k,
    }));
  }

  // Fallback: first array of objects/primitives inside the wrapper
  for (const [, child] of entries) {
    if (Array.isArray(child) && child.length > 0) {
      return extractRawItemsFromJsonValue(child, depth + 1);
    }
  }
  return [];
}

function parseJsonOrNdjson(text: string): { ok: true; value: unknown } | { ok: false } {
  const cleaned = text.replace(/^\ufeff/, "").trim();
  if (!cleaned) return { ok: true, value: [] };
  try {
    return { ok: true, value: JSON.parse(cleaned) };
  } catch {
    const lines = cleaned
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) return { ok: false };
    const parsedLines: unknown[] = [];
    for (const line of lines) {
      try {
        parsedLines.push(JSON.parse(line));
      } catch {
        return { ok: false };
      }
    }
    return { ok: true, value: parsedLines };
  }
}

function extractContactFields(record: Record<string, unknown>): Partial<ImportRow> {
  const entries = normalizedEntries(record);
  const directName = readFirstString(entries, [
    "contactname",
    "contato",
    "contact",
    "nomedocontato",
  ]);
  const directRole = readFirstString(entries, ["contactrole", "cargo", "role"]);
  const directEmail = readFirstString(entries, ["contactemail", "emailcontato", "email"]);
  const directPhone = readFirstString(entries, [
    "contactphone",
    "telefonecontato",
    "telefone",
    "phone",
    "celular",
  ]);
  const directLinkedin = readFirstString(entries, ["contactlinkedin", "linkedin", "linkedinurl"]);
  if (directName) {
    return {
      contactName: directName.slice(0, 200),
      ...(directRole ? { contactRole: directRole.slice(0, 120) } : {}),
      ...(directEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(directEmail)
        ? { contactEmail: directEmail.slice(0, 254) }
        : {}),
      ...(directPhone ? { contactPhone: directPhone.slice(0, 60) } : {}),
      ...(directLinkedin ? { contactLinkedin: directLinkedin.slice(0, 300) } : {}),
    };
  }
  for (const listKey of ["contacts", "contatos", "people", "committee", "socios", "qsa"]) {
    const list = entries.get(listKey);
    if (!Array.isArray(list)) continue;
    for (const candidate of list) {
      if (!isPlainRecord(candidate)) continue;
      const cEntries = normalizedEntries(candidate);
      const name = readFirstString(cEntries, ["name", "nome", "nomesocio", "contactname"]);
      if (!name) continue;
      const role = readFirstString(cEntries, [
        "role",
        "cargo",
        "qualificacao",
        "qualificacaosocio",
      ]);
      const email = readFirstString(cEntries, ["email", "e-mail"]);
      const phone = readFirstString(cEntries, ["phone", "telefone", "celular"]);
      const linkedin = readFirstString(cEntries, ["linkedin", "linkedinurl"]);
      return {
        contactName: name.slice(0, 200),
        ...(role ? { contactRole: role.slice(0, 120) } : {}),
        ...(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
          ? { contactEmail: email.slice(0, 254) }
          : {}),
        ...(phone ? { contactPhone: phone.slice(0, 60) } : {}),
        ...(linkedin ? { contactLinkedin: linkedin.slice(0, 300) } : {}),
      };
    }
  }
  return {};
}

function buildJsonImportRow(
  record: Record<string, unknown>,
  cnpj: string,
): {
  row: ImportRow;
  hasExplicitName: boolean;
} {
  const rawName = readNestedString(record, JSON_NAME_KEYS);
  const hasExplicitName = Boolean(rawName);
  const name = (rawName ?? `CNPJ ${cnpj}`).slice(0, ACCOUNT_NAME_MAX_LENGTH);
  const rawDomain = readNestedString(record, JSON_DOMAIN_KEYS);
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  const rawSegment = readNestedString(record, JSON_SEGMENT_KEYS);
  const segment = rawSegment ? rawSegment.slice(0, ACCOUNT_SEGMENT_MAX_LENGTH) : undefined;
  const rawFit = readNestedString(record, JSON_FIT_KEYS);
  const fit = rawFit ? fitOf(rawFit) : undefined;
  const city = readNestedString(record, JSON_CITY_KEYS)?.slice(0, 120);
  const state = readNestedString(record, JSON_STATE_KEYS)?.slice(0, 40).toUpperCase();
  const size = readNestedString(record, JSON_SIZE_KEYS)?.slice(0, 120);
  const contact = extractContactFields(record);

  return {
    hasExplicitName,
    row: {
      name,
      cnpj,
      ...(domain ? { domain } : {}),
      ...(segment ? { segment } : {}),
      ...(fit ? { fit } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(size ? { size } : {}),
      ...contact,
    },
  };
}

function mergeDuplicateRow(
  target: ImportRow,
  incoming: ImportRow,
  targetHadExplicitName: boolean,
  incomingHasExplicitName: boolean,
): boolean {
  let explicit = targetHadExplicitName;
  if (!targetHadExplicitName && incomingHasExplicitName) {
    target.name = incoming.name;
    explicit = true;
  }
  if (!target.domain && incoming.domain) target.domain = incoming.domain;
  if (!target.segment && incoming.segment) target.segment = incoming.segment;
  if (!target.fit && incoming.fit) target.fit = incoming.fit;
  if (!target.city && incoming.city) target.city = incoming.city;
  if (!target.state && incoming.state) target.state = incoming.state;
  if (!target.size && incoming.size) target.size = incoming.size;
  if (!target.contactName && incoming.contactName) {
    target.contactName = incoming.contactName;
    if (incoming.contactRole) target.contactRole = incoming.contactRole;
    if (incoming.contactEmail) target.contactEmail = incoming.contactEmail;
    if (incoming.contactPhone) target.contactPhone = incoming.contactPhone;
    if (incoming.contactLinkedin) target.contactLinkedin = incoming.contactLinkedin;
  }
  return explicit;
}

/**
 * Deterministically parses one or many JSON company sources in batch: extracts CNPJs, normalizes
 * to 14 digits, validates check digits, deduplicates across all files, and returns exact counts
 * (total, valid, invalid, duplicates) ready for the Accounts importer.
 */
export function parseAccountsJsonBatch(
  sources: readonly JsonBatchSource[],
): ParsedJsonAccountsBatch {
  if (sources.length === 0) {
    return {
      rows: [],
      cnpjs: [],
      counts: { total: 0, valid: 0, invalid: 0, duplicates: 0 },
      rejected: [],
      problems: ["empty-file"],
      sourcesProcessed: 0,
    };
  }

  const rows: ImportRow[] = [];
  const explicitNameFlags: boolean[] = [];
  const cnpjs: string[] = [];
  const indexByCnpj = new Map<string, number>();
  const rejected: JsonImportRejected[] = [];
  const problems = new Set<JsonImportProblem>();

  let total = 0;
  let valid = 0;
  let invalid = 0;
  let duplicates = 0;
  let sourcesProcessed = 0;
  let anyParsedSuccessfully = false;

  for (const [sourceIndex, rawSource] of sources.entries()) {
    const sourceName =
      typeof rawSource === "string"
        ? `source-${sourceIndex + 1}.json`
        : rawSource.name?.trim() || `source-${sourceIndex + 1}.json`;
    let parsedValue: unknown;
    if (typeof rawSource === "string") {
      const parsed = parseJsonOrNdjson(rawSource);
      if (!parsed.ok) {
        problems.add("invalid-json");
        continue;
      }
      parsedValue = parsed.value;
    } else if (rawSource.data !== undefined) {
      parsedValue = rawSource.data;
    } else if (rawSource.text !== undefined) {
      const parsed = parseJsonOrNdjson(rawSource.text);
      if (!parsed.ok) {
        problems.add("invalid-json");
        continue;
      }
      parsedValue = parsed.value;
    } else {
      continue;
    }
    anyParsedSuccessfully = true;
    sourcesProcessed += 1;

    const items = extractRawItemsFromJsonValue(parsedValue);
    for (const item of items) {
      total += 1;
      const cnpjInfo = item.record
        ? extractCnpjFromRecord(item.record, item.fallbackKey)
        : normalizeJsonCnpjCandidate(item.primitive);

      if (!cnpjInfo.normalized) {
        invalid += 1;
        rejected.push({
          row: total,
          reason: cnpjInfo.present ? "Invalid CNPJ" : "Missing CNPJ",
          source: sourceName,
          ...(cnpjInfo.rawText ? { cnpj: cnpjInfo.rawText } : {}),
        });
        continue;
      }

      const cnpj = cnpjInfo.normalized;
      const built = item.record
        ? buildJsonImportRow(item.record, cnpj)
        : { hasExplicitName: false, row: { name: `CNPJ ${cnpj}`, cnpj } satisfies ImportRow };

      const existingIndex = indexByCnpj.get(cnpj);
      if (existingIndex !== undefined) {
        duplicates += 1;
        explicitNameFlags[existingIndex] = mergeDuplicateRow(
          rows[existingIndex]!,
          built.row,
          explicitNameFlags[existingIndex] ?? false,
          built.hasExplicitName,
        );
        continue;
      }

      indexByCnpj.set(cnpj, rows.length);
      rows.push(built.row);
      explicitNameFlags.push(built.hasExplicitName);
      cnpjs.push(cnpj);
      valid += 1;
    }
  }

  if (!anyParsedSuccessfully) {
    return {
      rows: [],
      cnpjs: [],
      counts: { total: 0, valid: 0, invalid: 0, duplicates: 0 },
      rejected: [],
      problems: problems.size > 0 ? [...problems] : ["empty-file"],
      sourcesProcessed,
    };
  }

  if (total === 0) {
    problems.add("empty-file");
  }
  if (rows.length > ACCOUNT_IMPORT_MAX_ROWS) {
    return {
      rows: [],
      cnpjs: [],
      counts: { total, valid, invalid, duplicates },
      rejected,
      problems: ["too-many-rows"],
      sourcesProcessed,
    };
  }

  return {
    rows,
    cnpjs,
    counts: { total, valid, invalid, duplicates },
    rejected,
    problems: [...problems],
    sourcesProcessed,
  };
}

/** Parses a single JSON company payload with CNPJ normalization, validation and deduplication. */
export function parseAccountsJson(
  input: string | unknown,
  sourceName?: string,
): ParsedJsonAccountsBatch {
  if (typeof input === "string") {
    return parseAccountsJsonBatch([{ name: sourceName, text: input }]);
  }
  return parseAccountsJsonBatch([{ name: sourceName, data: input }]);
}
