import { BRAZIL_STATES, normalizeDomain } from "@althius/contracts";
import { cnpjsIn } from "./discovery-cascade.js";

/** Structured fields taken from a JobPosting (schema.org JSON-LD) or a close equivalent. */
export type JobPostingFields = {
  title?: string;
  companyName?: string;
  companyUrl?: string;
  datePosted?: string;
  city?: string;
  state?: string;
  cnpj?: string;
};

const BOARD_HOST =
  /(^|\.)(linkedin\.com|indeed\.com|indeed\.com\.br|gupy\.io|vagas\.com\.br|infojobs\.com\.br|catho\.com\.br|solides\.com|solides\.com\.br|solides\.jobs|glassdoor\.com|glassdoor\.com\.br)$/i;

const AGGREGATOR_HOST =
  /(^|\.)(trovit\.com|trovit\.com\.br|imovelweb\.com\.br|zapimoveis\.com\.br|vivareal\.com\.br|olx\.com\.br|chavesnamao\.com\.br|buscaimoveis\.com\.br|dfimoveis\.com\.br|casamineira\.com\.br|mercadolivre\.com\.br)$/i;

const REAL_ESTATE_LISTING =
  /\b(im[oó]veis|im[oó]vel|apartamentos?|casas? para venda|\u00e0 venda|a venda|aluguel|lan[cç]amento imobili[aá]rio)\b/i;

const REJECTED_COMPANY_NAME =
  /^(linkedin|indeed|infojobs|gupy|vagas|catho|solides|glassdoor|trampos|joinh|empregos?|jobs?|vagas\.com|indeed brasil|catho online)(\.(com|io|jobs)(\.br)?)?$/i;

const LISTING_OR_SEARCH_PATH =
  /\/(jobs?\/search|jobsearch|vagas-de-emprego|busca-de-vagas|search|encontrar-vagas|resultados)(\/|$|\?)/i;

const JOB_PAGE_PATTERNS: Array<{ test: RegExp; score: number }> = [
  { test: /\.gupy\.io\/(job|jobs|vaga)\b/i, score: 100 },
  { test: /vagas\.com\.br\/vagas\/\d+/i, score: 95 },
  { test: /infojobs\.com\.br\/vaga/i, score: 95 },
  { test: /(br\.)?indeed\.com(\.br)?\/(viewjob|vaga|jk=)/i, score: 90 },
  { test: /catho\.com\.br\/vagas?\/[^/?]+/i, score: 90 },
  { test: /solides\.(com|jobs|com\.br)/i, score: 85 },
  { test: /linkedin\.com\/jobs\/view\//i, score: 80 },
  { test: /\.gupy\.io\b/i, score: 70 },
  { test: /vagas\.com\.br\/vagas\//i, score: 65 },
  { test: /(carreiras|careers|trabalhe-?conosco|jobs)\./i, score: 50 },
  { test: /\/(carreiras|careers|trabalhe-?conosco|vagas)\b/i, score: 40 },
];

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function typesOf(node: Record<string, unknown>): string[] {
  const raw = node["@type"];
  const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
  return list.map((item) => String(item).split("/").pop()?.toLowerCase() ?? "");
}

function extractBalancedJson(
  text: string,
  start: number,
): { value: unknown; end: number } | undefined {
  const open = text[start];
  if (open !== "{" && open !== "[") return undefined;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        try {
          return { value: JSON.parse(text.slice(start, index + 1)), end: index + 1 };
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/** Collects JSON-LD (and close JSON) documents from HTML, markdown, or raw page text. */
export function parseJsonLdDocuments(text: string): unknown[] {
  const documents: unknown[] = [];
  const script = /<script[^>]*type=['"]application\/ld\+json['"][^>]*>/gi;
  for (let match = script.exec(text); match; match = script.exec(text)) {
    const cursor = match.index + match[0].length;
    const brace = text.indexOf("{", cursor);
    const bracket = text.indexOf("[", cursor);
    const from =
      brace >= 0 && (bracket < 0 || brace < bracket) ? brace : bracket >= 0 ? bracket : -1;
    if (from < 0 || from > cursor + 80) continue;
    const parsed = extractBalancedJson(text, from);
    if (parsed) documents.push(parsed.value);
  }
  const nextData = /<script[^>]*id=['"]__NEXT_DATA__['"][^>]*>/i.exec(text);
  if (nextData) {
    const from = text.indexOf("{", nextData.index + nextData[0].length);
    if (from >= 0 && from <= nextData.index + nextData[0].length + 80) {
      const parsed = extractBalancedJson(text, from);
      if (parsed) documents.push(parsed.value);
    }
  }
  let searchFrom = 0;
  while (searchFrom < text.length) {
    const marker = text.indexOf('"JobPosting"', searchFrom);
    if (marker < 0) break;
    const brace = text.lastIndexOf("{", marker);
    const parsed = brace >= 0 ? extractBalancedJson(text, brace) : undefined;
    if (parsed) {
      documents.push(parsed.value);
      searchFrom = parsed.end;
    } else {
      searchFrom = marker + 12;
    }
  }
  return documents;
}

function placeFromLocation(value: unknown): { city?: string; state?: string } {
  const nodes = Array.isArray(value) ? value : [value];
  for (const node of nodes) {
    const rec = asRecord(node);
    if (!rec) continue;
    const address = asRecord(rec.address) ?? rec;
    const city = asString(address.addressLocality ?? address.city ?? rec.addressLocality);
    const region = asString(address.addressRegion ?? address.state ?? rec.addressRegion);
    if (region) {
      const code = region.trim().toUpperCase();
      const state =
        code.length === 2
          ? BRAZIL_STATES.some((item) => item.code === code)
            ? code
            : undefined
          : BRAZIL_STATES.find((item) => item.name.toLowerCase() === region.toLowerCase())?.code;
      if (city || state) return { ...(city ? { city } : {}), ...(state ? { state } : {}) };
    } else if (city) {
      return { city };
    }
  }
  return {};
}

function fieldsFromJobPosting(node: Record<string, unknown>): JobPostingFields {
  const orgRaw = node.hiringOrganization ?? node.hiringOrganizationName ?? node.company;
  const org = typeof orgRaw === "string" ? { name: orgRaw } : (asRecord(orgRaw) ?? {});
  const companyName = asString(org.name ?? org.legalName ?? node.companyName);
  const companyUrl = asString(org.url ?? org.sameAs ?? node.companyUrl);
  const datePosted = asString(node.datePosted ?? node.publishedDate ?? node.datePublished);
  const title = asString(node.title ?? node.name);
  const place = placeFromLocation(node.jobLocation ?? node.jobLocationType);
  const identifier = asString(asRecord(node.identifier)?.value ?? node.identifier);
  const taxId = asString(
    org.taxID ?? org.vatID ?? asRecord(org.identifier)?.value ?? node.taxID ?? node.vatID,
  );
  const cnpj = cnpjsIn(`${identifier ?? ""} ${taxId ?? ""}`)[0];
  return {
    ...(title ? { title } : {}),
    ...(companyName ? { companyName } : {}),
    ...(companyUrl ? { companyUrl } : {}),
    ...(datePosted ? { datePosted } : {}),
    ...place,
    ...(cnpj ? { cnpj } : {}),
  };
}

function walkJobPostings(node: unknown, found: JobPostingFields[], depth = 0): void {
  if (node == null || depth > 12) return;
  if (Array.isArray(node)) {
    for (const item of node) walkJobPostings(item, found, depth + 1);
    return;
  }
  const rec = asRecord(node);
  if (!rec) return;
  if (typesOf(rec).some((type) => type === "jobposting")) {
    found.push(fieldsFromJobPosting(rec));
  }
  if (rec["@graph"] !== undefined) walkJobPostings(rec["@graph"], found, depth + 1);
  if (rec.publishedDate !== undefined || rec.datePosted !== undefined) {
    const company =
      asRecord(rec.company) ??
      asRecord(rec.hiringOrganization) ??
      asRecord(asRecord(rec.job)?.company) ??
      {};
    const companyName = asString(rec.companyName ?? company.name ?? rec.careerPageName);
    if (companyName || rec.publishedDate || rec.datePosted) {
      found.push(
        fieldsFromJobPosting({
          ...rec,
          ...(companyName ? { companyName } : {}),
        }),
      );
    }
  }
  for (const value of Object.values(rec)) {
    if (value && typeof value === "object") walkJobPostings(value, found, depth + 1);
  }
}

function uniquePostings(items: JobPostingFields[]): JobPostingFields[] {
  const out: JobPostingFields[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.companyName && !item.datePosted && !item.title) continue;
    const key = [item.companyName ?? "", item.datePosted ?? "", item.title ?? ""]
      .join("|")
      .toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Reads JobPosting records from HTML (script JSON-LD, Next.js data) or from markdown that still holds the JSON.
 */
export function extractJobPostingsFromText(text: string): JobPostingFields[] {
  if (!text.trim()) return [];
  const found: JobPostingFields[] = [];
  for (const document of parseJsonLdDocuments(text)) walkJobPostings(document, found);
  return uniquePostings(found).sort((a, b) => {
    const score = (item: JobPostingFields) =>
      (item.companyName ? 2 : 0) + (item.datePosted ? 2 : 0) + (item.city || item.state ? 1 : 0);
    return score(b) - score(a);
  });
}

/** A short, parse-friendly block appended to extracted page text so later parsers see company and date. */
export function formatJobPostingFacts(postings: JobPostingFields[]): string {
  return postings
    .map((item) => {
      const lines = [
        item.companyName ? `Empresa: ${item.companyName}` : "",
        item.datePosted ? `datePosted: ${item.datePosted}` : "",
        item.city || item.state
          ? `jobLocation: ${[item.city, item.state].filter(Boolean).join(", ")}`
          : "",
        item.title ? `title: ${item.title}` : "",
        item.companyUrl ? `companyUrl: ${item.companyUrl}` : "",
        item.cnpj ? `CNPJ: ${item.cnpj}` : "",
      ].filter(Boolean);
      return lines.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

/** Merges JobPosting facts parsed from HTML (preferred) and markdown into the extracted text. */
export function mergeJobPostingFacts(markdown: string, htmlOrText = ""): string {
  const postings = uniquePostings([
    ...extractJobPostingsFromText(htmlOrText),
    ...extractJobPostingsFromText(markdown),
  ]);
  if (postings.length === 0) return markdown;
  const facts = formatJobPostingFacts(postings);
  if (!facts || markdown.includes(facts)) return markdown;
  return `${facts}\n\n${markdown}`;
}

function looksLikeState(value: string): string | undefined {
  const trimmed = value.trim();
  const code = trimmed.toUpperCase();
  if (code.length === 2) return BRAZIL_STATES.some((item) => item.code === code) ? code : undefined;
  return BRAZIL_STATES.find((item) => item.name.toLowerCase() === trimmed.toLowerCase())?.code;
}

/** True when a parsed "company" is actually a job board, a listing title, or a place name such as "Santana/SP". */
export function isRejectedCompanyName(name: string): boolean {
  const trimmed = name.replace(/\s+/g, " ").trim();
  if (trimmed.length < 2) return true;
  if (REJECTED_COMPANY_NAME.test(trimmed)) return true;
  if (/confidencial|\*{3,}|n[aã]o informad/i.test(trimmed)) return true;
  if (/^(trovit|imovelweb|zap im[o\u00f3]veis|viva real|olx|chaves na m[a\u00e3]o)$/i.test(trimmed))
    return true;
  if (
    /\b(vagas de emprego|encontre oportunidades|resultados da busca|job search)\b/i.test(trimmed)
  ) {
    return true;
  }
  if (/^[\p{L}'`. ]{2,40}\s*[,/|–-]\s*[A-Z]{2}$/u.test(trimmed)) return true;
  const parts = trimmed.split(/\s*[,/|–-]\s*/);
  if (parts.length === 2 && looksLikeState(parts[1]!)) return true;
  if (looksLikeState(trimmed)) return true;
  const folded = trimmed.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (
    /^(sao paulo|rio de janeiro|belo horizonte|brasilia|curitiba|porto alegre|salvador|fortaleza|recife|campinas|guarulhos|osasco|niteroi|santo andre|sao bernardo do campo)$/.test(
      folded,
    )
  ) {
    return true;
  }
  return false;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return undefined;
  }
}

/** 0 = skip (search/listing page); higher means a likely individual job posting. */
export function jobPagePriority(url: string): number {
  const href = url.trim();
  if (!href) return 0;
  const host = hostOf(href);
  if (host && AGGREGATOR_HOST.test(host)) return 0;
  if (LISTING_OR_SEARCH_PATH.test(href)) return 0;
  for (const pattern of JOB_PAGE_PATTERNS) {
    if (pattern.test.test(href)) return pattern.score;
  }
  if (host && BOARD_HOST.test(host)) return 10;
  return 0;
}

const CAREER_SUBDOMAINS = /^(jobs|carreiras|careers|trabalheconosco|vagas|trabalhe-conosco)$/i;

/**
 * Candidate corporate domains derived from a job URL (Gupy company subdomain, careers host).
 * Guessed domains are for Receita emailDomain lookup, not for storing on the company until confirmed.
 */
export function companyDomainsFromJobUrl(url: string): string[] {
  const href = url.trim();
  if (!href) return [];
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return [];
  }
  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  const domains = new Set<string>();
  const gupy = host.match(/^([a-z0-9-]+)\.gupy\.io$/);
  if (gupy?.[1] && !/^(www|portal|app|blog)$/i.test(gupy[1])) {
    const slug = gupy[1];
    domains.add(`${slug}.com.br`);
    domains.add(`${slug}.com`);
    domains.add(`${slug}.net.br`);
    if (slug.includes("-")) {
      const compact = slug.replace(/-/g, "");
      domains.add(`${compact}.com.br`);
    }
  }
  const labels = host.split(".");
  if (labels.length >= 3 && CAREER_SUBDOMAINS.test(labels[0]!)) {
    const root = labels.slice(1).join(".");
    if (root && !BOARD_HOST.test(root)) domains.add(root);
  } else if (
    host &&
    !BOARD_HOST.test(host) &&
    /\/(carreiras|careers|trabalhe-?conosco|vagas)\b/i.test(parsed.pathname)
  ) {
    domains.add(host);
  }
  return [...domains];
}

export function corporateDomainFrom(urlOrHost: string | null | undefined): string | undefined {
  if (!urlOrHost) return undefined;
  const domain = normalizeDomain(urlOrHost) ?? undefined;
  if (!domain || BOARD_HOST.test(domain)) return undefined;
  return domain;
}

/** True when the page is a real-estate or classifieds listing, not a hiring post. */
export function isRejectedJobListing(title: string, url = ""): boolean {
  const host = hostOf(url);
  if (host && AGGREGATOR_HOST.test(host)) return true;
  return REAL_ESTATE_LISTING.test(title);
}
