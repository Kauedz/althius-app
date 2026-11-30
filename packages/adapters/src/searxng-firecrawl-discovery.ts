import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import {
  BRAZIL_STATES,
  DEFAULT_POSTED_WITHIN,
  type DiscoveryCriteria,
  MAX_INVESTIGATION_PAGES_PER_SEARCH,
  POSTED_WITHIN_DAYS,
  type PostedWithin,
} from "@althius/contracts";
import { getLogger } from "@althius/logging";
import { cnpjsIn } from "./discovery-cascade.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { inPlace } from "./discovery-provider.js";
import { expandJobRoles, jobTitleMatchesRoles } from "./discovery-role-families.js";
import type { PageExtractor } from "./firecrawl-client.js";
import { extractBrazilianPhone, extractCompanyFactsFromPage } from "./firecrawl-client.js";
import { isBoardTemplateCnpj } from "./hiring-company-cnpj.js";
import {
  hydrateJobBoardListings,
  type JobBoardListing,
  type ListingFetch,
  listingToFoundCompany,
  streamJobBoardListings,
  stripRepeatedTemplateCnpjs,
} from "./job-board-listings.js";
import {
  companyDomainsFromJobUrl,
  corporateDomainFrom,
  extractJobPostingsFromText,
  isRejectedCompanyName,
  isRejectedJobListing,
  type JobPostingFields,
  jobPagePriority,
} from "./job-posting-extract.js";
import { isExcludedStaffingCompany } from "./staffing-company.js";

/** How many SearXNG queries run at once (the service is lightweight). */
export const SIGNAL_SEARCH_CONCURRENCY = 2;
/** How many Firecrawl/HTTP page reads run at once (protects self-hosted RAM). */
export const SIGNAL_EXTRACT_CONCURRENCY = 3;
/** Timeout for one SearXNG query. */
export const SIGNAL_SEARCH_TIMEOUT_MS = 8_000;
/** Timeout for one page extraction. */
export const SIGNAL_EXTRACT_TIMEOUT_MS = 12_000;
/** Overall cap when the caller gave no deadline. */
export const SIGNAL_SEARCH_DEADLINE_MS = 90_000;
/** Role-term variants tried first for a sales-like search. */
export const SALES_QUERY_VARIANTS = [
  "vendas",
  "comercial",
  "SDR",
  "BDR",
  "closer",
  "executivo de contas",
  "consultor de vendas",
] as const;

export type SignalBoard = {
  id: string;
  /** Evidence source label stored on the company. */
  source: string;
  /** Board hostname used as a keyword (not a `site:` operator — those trip CAPTCHA). */
  site: string;
  /** Optional path fragment that points at an individual job page. */
  pathHint?: string;
};

/** Job boards whose pages usually expose company + date (JSON-LD or equivalent). */
export const JOB_BOARDS: readonly SignalBoard[] = [
  { id: "gupy", source: "gupy", site: "gupy.io", pathHint: "gupy.io/job" },
  { id: "vagas", source: "vagas", site: "vagas.com.br", pathHint: "vagas.com.br/vagas" },
  { id: "infojobs", source: "infojobs", site: "infojobs.com.br", pathHint: "infojobs.com.br/vaga" },
  { id: "indeed", source: "indeed", site: "indeed.com.br", pathHint: "viewjob" },
  { id: "catho", source: "catho", site: "catho.com.br", pathHint: "catho.com.br/vagas" },
  { id: "solides", source: "solides", site: "solides.jobs" },
  { id: "linkedin", source: "linkedin", site: "linkedin.com/jobs/view" },
  { id: "careers", source: "carreiras", site: "" },
];

/** Ad libraries the self-hosted search looks at. */
export const AD_BOARDS: readonly SignalBoard[] = [
  { id: "meta", source: "ads", site: "facebook.com/ads/library" },
  { id: "google", source: "ads", site: "adstransparency.google.com" },
  { id: "ads-web", source: "ads", site: "" },
];

const PT_MONTHS: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  março: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
};

const EN_MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function atUtcDay(year: number, month: number, day: number): Date | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return date;
}

function fromRelative(count: number, unit: string, now: Date): Date | undefined {
  const ms =
    unit.startsWith("hora") || unit.startsWith("hour")
      ? count * 3_600_000
      : unit.startsWith("dia") || unit.startsWith("day")
        ? count * 86_400_000
        : unit.startsWith("semana") || unit.startsWith("week")
          ? count * 7 * 86_400_000
          : unit.startsWith("mes") || unit.startsWith("mês") || unit.startsWith("month")
            ? count * 30 * 86_400_000
            : undefined;
  if (ms === undefined) return undefined;
  return new Date(now.getTime() - ms);
}

/**
 * Parses a job/ad posting date from a snippet or page. Returns an instant, or undefined when no date is found.
 * Missing dates stay "não verificado"; only a parsed date older than the window is "reprovado".
 */
export function parsePostedDateFromText(text: string, now = new Date()): Date | undefined {
  const raw = text.replace(/\s+/g, " ").trim();
  if (!raw) return undefined;

  const iso = raw.match(
    /\b(20\d{2})-([01]\d)-([0-3]\d)(?:[T\s]([0-2]\d):([0-5]\d)(?::([0-5]\d))?)?/,
  );
  if (iso) {
    if (iso[4]) {
      const date = new Date(
        Date.UTC(
          Number(iso[1]),
          Number(iso[2]) - 1,
          Number(iso[3]),
          Number(iso[4]),
          Number(iso[5] ?? 0),
          Number(iso[6] ?? 0),
        ),
      );
      if (!Number.isNaN(date.getTime())) return date;
    } else {
      const date = atUtcDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
      if (date) return date;
    }
  }

  const br = raw.match(/\b([0-3]?\d)[/-]([01]?\d)[/-](20\d{2})\b/);
  if (br) {
    const date = atUtcDay(Number(br[3]), Number(br[2]), Number(br[1]));
    if (date) return date;
  }

  const ptLong = raw.match(/\b([0-3]?\d)\s+de\s+([A-Za-zçãáéíóúôõ]+)\s+de\s+(20\d{2})\b/i);
  if (ptLong) {
    const month = PT_MONTHS[ptLong[2]!.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")];
    if (month) {
      const date = atUtcDay(Number(ptLong[3]), month, Number(ptLong[1]));
      if (date) return date;
    }
  }

  const enLong = raw.match(/\b([A-Za-z]+)\s+([0-3]?\d)(?:st|nd|rd|th)?,?\s+(20\d{2})\b/);
  if (enLong) {
    const month = EN_MONTHS[enLong[1]!.toLowerCase()];
    if (month) {
      const date = atUtcDay(Number(enLong[3]), month, Number(enLong[2]));
      if (date) return date;
    }
  }

  const lower = raw.toLowerCase();
  if (/\bhoje\b|\btoday\b/.test(lower)) return now;
  if (/\bontem\b|\byesterday\b/.test(lower)) return new Date(now.getTime() - 86_400_000);
  if (/\banteontem\b/.test(lower)) return new Date(now.getTime() - 2 * 86_400_000);

  const relPt = lower.match(/\bhá\s+(\d+)\s+(hora|horas|dia|dias|semana|semanas|m[eê]s|meses)\b/);
  if (relPt) return fromRelative(Number(relPt[1]), relPt[2]!, now);
  const relEn = lower.match(
    /\b(?:posted\s+)?(\d+)\s+(hour|hours|day|days|week|weeks|month|months)\s+ago\b/,
  );
  if (relEn) return fromRelative(Number(relEn[1]), relEn[2]!, now);
  return undefined;
}

export function isWithinPostedWindow(
  publishedAt: Date,
  postedWithin: PostedWithin,
  now = new Date(),
): boolean {
  const days = POSTED_WITHIN_DAYS[postedWithin];
  return now.getTime() - publishedAt.getTime() <= days * 86_400_000;
}

/** Maps a discovery recency window onto SearXNG's day/week/month time_range. */
export function searxTimeRangeOf(
  postedWithin: PostedWithin | undefined,
): "day" | "week" | "month" | undefined {
  if (!postedWithin) return undefined;
  if (postedWithin === "24h") return "day";
  if (postedWithin === "30d") return "month";
  return "week";
}

export function placeTerms(
  criteria: Pick<DiscoveryCriteria, "state" | "cities" | "city">,
): string[] {
  const terms: string[] = [];
  const code = criteria.state?.trim().toUpperCase();
  const state = code ? BRAZIL_STATES.find((item) => item.code === code) : undefined;
  if (state) terms.push(state.name, state.code);
  for (const city of [criteria.city, ...(criteria.cities ?? [])]) {
    const name = city?.trim();
    if (name) terms.push(name);
  }
  return [...new Set(terms)];
}

function foldTerm(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
}

export function searchTermsOf(criteria: DiscoveryCriteria): string[] {
  const roles = (criteria.jobRoles ?? []).map((role) => role.trim()).filter(Boolean);
  if (roles.length > 0) return expandJobRoles(roles).slice(0, 6);
  const query = criteria.query?.trim();
  if (query) return [query];
  const industry = criteria.industry?.trim();
  return industry ? [industry] : [];
}

function isSalesLike(criteria: DiscoveryCriteria): boolean {
  const asked = [...(criteria.jobRoles ?? []), criteria.query ?? "", criteria.industry ?? ""];
  return asked.some((term) => /venda|comercial|sdr|bdr|sales|closer/.test(foldTerm(term)));
}

/** Individual query subjects — one term per SearXNG query, never a long OR group. */
export function jobRoleQueryVariants(criteria: DiscoveryCriteria): string[] {
  const terms: string[] = [];
  const push = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    if (terms.some((existing) => foldTerm(existing) === foldTerm(trimmed))) return;
    terms.push(trimmed);
  };
  for (const term of searchTermsOf(criteria)) push(term);
  if (isSalesLike(criteria)) {
    for (const term of SALES_QUERY_VARIANTS) push(term);
  }
  return terms.slice(0, 8);
}

function queryForBoard(board: SignalBoard, subject: string, place: string): string | undefined {
  if (board.id === "careers") {
    const query = [subject, '"vaga de emprego"', '"trabalhe conosco"', place]
      .filter(Boolean)
      .join(" ");
    return query || undefined;
  }
  if (board.id === "ads-web" || board.id === "meta" || board.id === "google") {
    const query = [
      subject,
      board.site,
      '("biblioteca de anúncios" OR "ads library" OR anúncios)',
      place,
    ]
      .filter(Boolean)
      .join(" ");
    return query || undefined;
  }
  // Domain keyword + "vaga de", not a path or site: operator: Bing matches these; site: and
  // slash paths often return nothing or trip upstream engines.
  const query = [board.site, '"vaga de"', subject, place].filter(Boolean).join(" ");
  return query || undefined;
}

export type SignalSearchQuery = {
  board: SignalBoard;
  query: string;
  timeRange?: "day" | "week" | "month";
};

/**
 * Builds SearXNG queries in priority order: reliable job-page boards and primary role terms first,
 * then more boards and title variants. Each query is a short keyword string (no `site:` operator).
 */
export function buildSignalDiscoveryQueries(
  criteria: DiscoveryCriteria,
  boards: readonly SignalBoard[],
): SignalSearchQuery[] {
  const terms = jobRoleQueryVariants(criteria);
  const subjects = terms.length > 0 ? terms : [""];
  const place = placeTerms(criteria)[0] ?? "";
  const timeRange = searxTimeRangeOf(criteria.postedWithin);
  const out: SignalSearchQuery[] = [];
  const push = (board: SignalBoard, subject: string) => {
    const query = queryForBoard(board, subject, place);
    if (!query) return;
    out.push({ board, query, ...(timeRange ? { timeRange } : {}) });
  };
  const earlyIds = new Set(["gupy", "vagas", "infojobs", "indeed", "meta", "google"]);
  const early = boards.filter((board) => earlyIds.has(board.id));
  const later = boards.filter((board) => !earlyIds.has(board.id));
  const primary = subjects.slice(0, 2);
  const rest = subjects.slice(2);
  for (const subject of primary) {
    for (const board of early) push(board, subject);
  }
  for (const subject of [subjects[0], ...rest]
    .filter((item, index, all): item is string => !!item && all.indexOf(item) === index)
    .slice(0, 4)) {
    for (const board of later) push(board, subject);
  }
  for (const subject of rest) {
    for (const board of early) push(board, subject);
  }
  return out;
}

function boardOfUrl(url: string, boards: readonly SignalBoard[]): SignalBoard | undefined {
  const host = url.toLowerCase();
  if (host.includes("gupy.io")) return boards.find((board) => board.id === "gupy");
  if (host.includes("linkedin.com")) return boards.find((board) => board.id === "linkedin");
  if (host.includes("indeed.")) return boards.find((board) => board.id === "indeed");
  if (host.includes("vagas.com.br")) return boards.find((board) => board.id === "vagas");
  if (host.includes("infojobs.")) return boards.find((board) => board.id === "infojobs");
  if (host.includes("catho.")) return boards.find((board) => board.id === "catho");
  if (host.includes("solides.")) return boards.find((board) => board.id === "solides");
  if (host.includes("facebook.com/ads") || host.includes("adstransparency.google")) {
    return boards.find((board) => board.source === "ads");
  }
  return boards.find((board) => board.id === "careers" || board.id === "ads-web");
}

const LISTING_TITLE =
  /\b(vagas de emprego|vagas de vendas em|vagas de vendedor em|encontre oportunidades|job search|resultados da busca|p[aá]gina n[aã]o encontrada)\b/i;

function cleanCompanyName(name: string | undefined): string | undefined {
  const cleaned = name
    ?.replace(/\s+[-|].*$/, "")
    .replace(/\s+\((vagas|jobs|linkedin|indeed|gupy|catho|infojobs|solides)\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2) return undefined;
  if (isRejectedCompanyName(cleaned)) return undefined;
  return cleaned;
}

export function parseJobListing(
  input: {
    title: string;
    url: string;
    snippet: string;
    markdown?: string | undefined;
  },
  options: { signalId: string; source: string },
): FoundCompany | null {
  const text = `${input.title}\n${input.snippet}\n${input.markdown ?? ""}`;
  if (LISTING_TITLE.test(input.title)) return null;
  if (isRejectedJobListing(`${input.title}\n${input.snippet}`, input.url)) return null;
  const posting: JobPostingFields | undefined = extractJobPostingsFromText(text)[0];
  const title = input.title.trim();
  let phrase = posting?.title || title;
  let name: string | undefined = cleanCompanyName(posting?.companyName);

  const linkedin = title.match(/^(.*?)\s+[-–—]\s+(.*?)\s+\|\s+LinkedIn\s*$/i);
  const indeed = title.match(/^(.*?)\s+[-–—]\s+(.*?)\s+[-–—]\s+Indeed/i);
  const atEn = title.match(/^(.*?)\s+(?:at|@)\s+(.+?)(?:\s+\||$)/i);
  const atPt = title.match(/^(.*?)\s+na\s+(.+?)(?:\s+\||$)/i);
  const dash = title.match(/^(.*?)\s+[-–—]\s+(.+?)(?:\s+\||$)/);
  if (!name) {
    if (linkedin) {
      phrase = linkedin[1]!.trim();
      name = cleanCompanyName(linkedin[2]!);
    } else if (indeed) {
      phrase = indeed[1]!.trim();
      name = cleanCompanyName(indeed[2]!);
    } else if (atPt) {
      phrase = atPt[1]!.trim();
      name = cleanCompanyName(atPt[2]!);
    } else if (atEn) {
      phrase = atEn[1]!.trim();
      name = cleanCompanyName(atEn[2]!);
    } else if (dash && dash[2] && dash[2].length > 2) {
      phrase = dash[1]!.trim();
      name = cleanCompanyName(dash[2]!);
    }
  } else if (posting?.title) {
    phrase = posting.title;
  }

  const companyLine = text.match(
    /(?:empresa|company|contratante|advertiser|anunciante)\s*[:-]\s*([^\n|]{3,80})/i,
  );
  if (!name && companyLine) name = cleanCompanyName(companyLine[1]!);
  if (!name) return null;

  const cnpj = posting?.cnpj || cnpjsIn(text)[0];
  const phone = extractBrazilianPhone(text);
  const published =
    (posting?.datePosted ? parsePostedDateFromText(posting.datePosted) : undefined) ??
    parsePostedDateFromText(text);
  const place = text.match(
    /\b([A-ZÁÉÍÓÚÂÊÔÃÕ][\p{L}'`.]+(?:\s+d[aeo]s?\s+[A-ZÁÉÍÓÚÂÊÔÃÕ][\p{L}'`.]+)*)\s*[,/–-]\s*([A-Z]{2})\b/u,
  );
  const city = posting?.city || place?.[1];
  const state = posting?.state || place?.[2]?.toUpperCase();
  const domain =
    corporateDomainFrom(posting?.companyUrl) ??
    corporateDomainFrom(
      text.match(/\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i)?.[0] ?? input.url,
    );
  const url = /^https?:\/\//i.test(input.url) ? input.url : undefined;
  return {
    name,
    ...(domain ? { domain } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    country: "BR",
    ...(city || state
      ? { location: { ...(city ? { city } : {}), ...(state ? { state } : {}) } }
      : {}),
    ...(cnpj ? { cnpj } : {}),
    evidence: {
      typeId: options.signalId,
      phrase: (phrase || title).slice(0, 300),
      source: options.source,
      ...(url ? { url } : {}),
      ...(published ? { publishedAt: published.toISOString() } : {}),
    },
    ...(phone ? { profile: { phone } } : {}),
  };
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index]!;
      try {
        out[index] = { status: "fulfilled", value: await worker(item, index) };
      } catch (reason) {
        out[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, run));
  return out;
}

/** Receita lookup used to attach a CNPJ from a careers/Gupy domain or a name+city match. */
export type SignalRegistryMatch = {
  cnpj: string;
  legalName?: string | null;
  city?: string | null;
  state?: string | null;
  domain?: string | null;
  headOffice?: boolean | null;
};

export type SignalRegistryLookup = {
  byDomain: (domain: string) => Promise<SignalRegistryMatch[]>;
  byNamePlace: (input: {
    name: string;
    city?: string;
    state?: string;
    domain?: string;
    phone?: string;
  }) => Promise<SignalRegistryMatch | null>;
};

function pickUniqueMatch(
  rows: SignalRegistryMatch[],
  company: FoundCompany,
): SignalRegistryMatch | undefined {
  let pool = rows;
  if (company.state) {
    const inState = rows.filter((row) => !row.state || row.state === company.state);
    if (inState.length > 0) pool = inState;
  }
  const roots = new Set(pool.map((row) => row.cnpj.replace(/\D/g, "").slice(0, 8)));
  if (roots.size !== 1) return undefined;
  return pool.find((row) => row.headOffice) ?? pool[0];
}

export type SearxngFirecrawlDiscoveryDeps = {
  search: WebSearchProvider;
  extractor: PageExtractor;
  kind: "jobs" | "ads";
  now?: () => number;
  searchConcurrency?: number;
  extractConcurrency?: number;
  searchTimeoutMs?: number;
  extractTimeoutMs?: number;
  maxPages?: number;
  registry?: SignalRegistryLookup;
  /** Board listing HTTP. `"none"` skips Catho/InfoJobs (unit tests). Omitted uses the default fetch. */
  listingFetch?: ListingFetch | "default" | "none";
};

/**
 * Companies giving a hiring or ads signal, found through self-hosted SearXNG (sources) and
 * Firecrawl (page extract). Apify is not used. Receita can also be queried here by domain or name+city;
 * the runner cascade still confirms the CNPJ afterwards.
 */
export class SearxngFirecrawlDiscovery implements DiscoveryProvider {
  readonly name: "jobs" | "ads";

  constructor(private readonly deps: SearxngFirecrawlDiscoveryDeps) {
    this.name = deps.kind;
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const boards = this.deps.kind === "ads" ? AD_BOARDS : JOB_BOARDS;
    const queries = buildSignalDiscoveryQueries(criteria, boards);
    const left: Partial<Record<LeftReason, number>> = {};
    const leave = (reason: LeftReason) => {
      left[reason] = (left[reason] ?? 0) + 1;
    };
    if (queries.length === 0) {
      onStats?.({ returned: 0, named: 0, inPlace: 0, left });
      return [];
    }

    const now = () => (this.deps.now ?? Date.now)();
    const deadline = now() + (scope?.deadlineMs ?? SIGNAL_SEARCH_DEADLINE_MS);
    const signalId =
      criteria.signal ?? (this.deps.kind === "ads" ? "anuncios-meta" : "abertura-de-vagas");
    const postedWithin =
      this.deps.kind === "jobs"
        ? (criteria.postedWithin ?? DEFAULT_POSTED_WITHIN)
        : criteria.postedWithin;
    const roles = criteria.jobRoles ?? [];
    await scope?.onProgress?.({
      stage: "scrape",
      place: jobRoleQueryVariants(criteria).slice(0, 3).join(", ") || signalId,
    });

    const remaining = () => Math.max(0, deadline - now());
    const hitsByUrl = new Map<string, { hit: WebSearchHit; board: SignalBoard; score: number }>();
    const extracted = new Map<string, string>();
    const found: FoundCompany[] = [];
    const seen = new Set<string>();
    let returned = 0;
    let searchFailures = 0;
    let queriesAttempted = 0;
    let delivered = 0;
    const cap = Math.max(
      0,
      Math.min(
        MAX_INVESTIGATION_PAGES_PER_SEARCH,
        this.deps.maxPages ?? MAX_INVESTIGATION_PAGES_PER_SEARCH,
      ),
    );
    const target = Math.max(1, scope?.target ?? limit);
    const looksQualified = (company: FoundCompany) =>
      Boolean(
        company.cnpj &&
          (company.profile?.match?.tier === "high" || company.profile?.registryStatus) &&
          company.evidence?.publishedAt &&
          (!postedWithin ||
            isWithinPostedWindow(
              new Date(company.evidence.publishedAt),
              postedWithin,
              new Date(now()),
            )),
      );

    const qualifiedCount = () => found.filter(looksQualified).length;

    const receitaByName = new Map<string, Promise<SignalRegistryMatch | null>>();
    const receitaByDomain = new Map<string, Promise<SignalRegistryMatch[]>>();
    const nameKey = (company: FoundCompany) =>
      `${company.name.trim().toLowerCase()}|${(company.city ?? "").trim().toLowerCase()}|${(company.state ?? "").trim().toUpperCase()}`;
    const withHighMatch = (company: FoundCompany, match: SignalRegistryMatch): FoundCompany => ({
      ...company,
      cnpj: match.cnpj,
      name: match.legalName?.trim() || company.name,
      ...(match.domain
        ? { domain: match.domain }
        : company.domain
          ? { domain: company.domain }
          : {}),
      profile: {
        ...company.profile,
        match: { method: "registry", confidence: 90, tier: "high" as const },
      },
    });

    const attachRegistry = async (
      company: FoundCompany,
      pageUrl: string,
    ): Promise<FoundCompany> => {
      const lookup = this.deps.registry;
      let current = company;
      if (current.cnpj && isBoardTemplateCnpj(current.cnpj)) {
        const { cnpj: _dropped, ...rest } = current;
        current = rest;
      }
      if (!lookup) return current;
      const domains = [
        current.domain,
        corporateDomainFrom(current.evidence?.url),
        ...companyDomainsFromJobUrl(pageUrl),
      ].filter((item, index, all): item is string => Boolean(item) && all.indexOf(item) === index);
      for (const domain of domains) {
        let pending = receitaByDomain.get(domain);
        if (!pending) {
          pending = lookup.byDomain(domain).catch(() => []);
          receitaByDomain.set(domain, pending);
        }
        const rows = await pending;
        const match = pickUniqueMatch(rows, current);
        if (match) return withHighMatch(current, match);
      }
      if (current.city && current.state) {
        const key = nameKey(current);
        let pending = receitaByName.get(key);
        if (!pending) {
          pending = lookup
            .byNamePlace({
              name: current.name,
              city: current.city,
              state: current.state,
              ...(current.domain ? { domain: current.domain } : {}),
              ...(current.profile?.phone ? { phone: current.profile.phone } : {}),
            })
            .catch(() => null);
          receitaByName.set(key, pending);
        }
        const match = await pending;
        if (match) return withHighMatch(current, match);
      }
      return current;
    };

    const acceptCompany = async (
      raw: FoundCompany,
      pageUrl: string,
    ): Promise<FoundCompany | undefined> => {
      let company = raw;
      if (isExcludedStaffingCompany(company, criteria)) {
        leave("activity");
        return undefined;
      }
      if (
        this.deps.kind === "jobs" &&
        roles.length > 0 &&
        !jobTitleMatchesRoles(company.evidence?.phrase, roles)
      ) {
        return undefined;
      }
      const publishedRaw = company.evidence?.publishedAt;
      if (publishedRaw && postedWithin) {
        const published = new Date(publishedRaw);
        if (
          !Number.isNaN(published.getTime()) &&
          !isWithinPostedWindow(published, postedWithin, new Date(now()))
        ) {
          leave("posted");
          return undefined;
        }
      }
      if (
        (criteria.state || criteria.city || (criteria.cities?.length ?? 0) > 0) &&
        !inPlace(company, criteria)
      ) {
        if (company.city || company.state) {
          leave("place");
          return undefined;
        }
      }
      if (extracted.get(pageUrl) && !company.cnpj) {
        const facts = extractCompanyFactsFromPage({
          url: pageUrl,
          markdown: extracted.get(pageUrl)!,
          source: "firecrawl",
        });
        if (facts.cnpjs[0] && !isBoardTemplateCnpj(facts.cnpjs[0])) {
          company = { ...company, cnpj: facts.cnpjs[0] };
        }
        if (facts.phone)
          company = { ...company, profile: { ...company.profile, phone: facts.phone } };
      }
      company = await attachRegistry(company, pageUrl);
      const key = (company.cnpj?.slice(0, 8) || company.domain || company.name).toLowerCase();
      if (seen.has(key)) return undefined;
      seen.add(key);
      found.push(company);
      return company;
    };

    const extractPending = async () => {
      if (remaining() < 1_000 || extracted.size >= cap) return;
      const pending = [...hitsByUrl.values()]
        .filter((row) => !extracted.has(row.hit.url) && row.score >= 40)
        .sort((a, b) => b.score - a.score)
        .slice(0, cap - extracted.size);
      if (pending.length === 0) return;
      const extractTimeout = Math.min(
        this.deps.extractTimeoutMs ?? SIGNAL_EXTRACT_TIMEOUT_MS,
        Math.max(1_000, remaining()),
      );
      const pages = await mapPool(
        pending,
        this.deps.extractConcurrency ?? SIGNAL_EXTRACT_CONCURRENCY,
        async (row) => {
          const page = await this.deps.extractor.extract(row.hit.url, {
            mode: "lightweight-first",
            signal: AbortSignal.timeout(extractTimeout),
          });
          return { url: row.hit.url, markdown: page?.markdown, title: page?.title };
        },
      );
      const fresh: FoundCompany[] = [];
      for (const [index, settled] of pages.entries()) {
        const url = pending[index]!.hit.url;
        const markdown =
          settled.status === "fulfilled" && settled.value.markdown
            ? settled.value.markdown
            : undefined;
        extracted.set(url, markdown ?? "");
        const row = hitsByUrl.get(url)!;
        const hostBoard = boardOfUrl(url, boards) ?? row.board;
        const pageTitle = settled.status === "fulfilled" ? settled.value.title : undefined;
        const company = parseJobListing(
          {
            title: pageTitle || row.hit.title,
            url,
            snippet: row.hit.snippet,
            markdown,
          },
          { signalId, source: hostBoard.source },
        );
        if (!company) continue;
        returned += 1;
        const accepted = await acceptCompany(company, url);
        if (accepted) fresh.push(accepted);
      }
      if (fresh.length > 0 && scope?.onFound) {
        const count = await scope.onFound(fresh);
        if (typeof count === "number") delivered = Math.max(delivered, count);
      }
    };

    if (
      this.deps.kind === "jobs" &&
      this.deps.listingFetch &&
      this.deps.listingFetch !== "none" &&
      remaining() > 4_000
    ) {
      const stateCode = criteria.state?.trim().toUpperCase();
      const stateMeta = stateCode
        ? BRAZIL_STATES.find((item) => item.code === stateCode)
        : undefined;
      const listingFetch =
        this.deps.listingFetch && this.deps.listingFetch !== "default"
          ? this.deps.listingFetch
          : undefined;
      let acceptedTotal = 0;
      let listedTotal = 0;
      const hydrateLater: JobBoardListing[] = [];
      let batchGate = Promise.resolve();
      const locked = async (work: () => Promise<"continue" | "stop">) => {
        const previous = batchGate;
        let release: () => void = () => undefined;
        batchGate = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await work();
        } finally {
          release();
        }
      };

      const deliverAccepted = async (fresh: FoundCompany[]): Promise<"continue" | "stop"> => {
        if (fresh.length === 0)
          return delivered >= target || qualifiedCount() >= target ? "stop" : "continue";
        acceptedTotal += fresh.length;
        if (scope?.onFound) {
          const count = await scope.onFound(fresh);
          if (typeof count === "number") delivered = Math.max(delivered, count);
        }
        return delivered >= target || qualifiedCount() >= target ? "stop" : "continue";
      };

      const considerListings = async (rows: JobBoardListing[]): Promise<"continue" | "stop"> => {
        if (delivered >= target || qualifiedCount() >= target || remaining() < 1_500) return "stop";
        listedTotal += rows.length;
        const matched: FoundCompany[] = [];
        const attachedRows = await Promise.all(
          rows.map(async (item) => {
            const company = listingToFoundCompany(item, signalId);
            if (!company) return { item, attached: undefined };
            return { item, attached: await attachRegistry(company, item.url) };
          }),
        );
        for (const { item, attached } of attachedRows) {
          if (!attached) continue;
          if (looksQualified(attached)) {
            returned += 1;
            const accepted = await acceptCompany(attached, item.url);
            if (accepted) matched.push(accepted);
          } else if (item.source !== "gupy") {
            hydrateLater.push(item);
          }
        }
        return deliverAccepted(matched);
      };

      await streamJobBoardListings({
        roles: jobRoleQueryVariants(criteria),
        place: {
          ...(criteria.city ? { city: criteria.city } : {}),
          ...(criteria.state ? { state: criteria.state } : {}),
          ...(stateMeta?.name ? { stateName: stateMeta.name } : {}),
        },
        ...(postedWithin ? { postedWithin } : {}),
        now: new Date(now()),
        ...(listingFetch ? { fetch: listingFetch } : {}),
        signal: AbortSignal.timeout(Math.max(1_000, remaining())),
        deadlineMs: Math.min(20_000, Math.max(1_000, remaining() - 6_000)),
        maxListings: Math.max(target * 5, 28),
        concurrency: 6,
        acceptCompany: (name) => !isExcludedStaffingCompany({ name }, criteria),
        onBatch: (rows) => locked(() => considerListings(rows)),
      });

      // Catho/InfoJobs pages without a Receita hit yet: hydrate leftover job pages, then try again.
      while (
        hydrateLater.length > 0 &&
        delivered < target &&
        qualifiedCount() < target &&
        remaining() > 2_000
      ) {
        const wave = hydrateLater.splice(0, 8);
        const hydrated = stripRepeatedTemplateCnpjs(
          await hydrateJobBoardListings(wave, {
            ...(listingFetch ? { fetch: listingFetch } : {}),
            signal: AbortSignal.timeout(Math.max(1_000, remaining())),
            deadlineMs: Math.min(8_000, Math.max(1_000, remaining() - 2_000)),
            limit: wave.length,
            concurrency: 6,
          }),
        );
        const fresh: FoundCompany[] = [];
        for (const item of hydrated) {
          if (delivered >= target || qualifiedCount() >= target) break;
          const company = listingToFoundCompany(item, signalId);
          if (!company) continue;
          const accepted = await acceptCompany(company, item.url);
          if (accepted && looksQualified(accepted)) fresh.push(accepted);
        }
        if ((await deliverAccepted(fresh)) === "stop") break;
      }

      getLogger().info("discovery board listings", {
        listed: listedTotal,
        accepted: acceptedTotal,
        qualified: qualifiedCount(),
        delivered,
        skippedVagasIndeed: "vps-cloudflare-403",
      });
    }

    const batchSize = this.deps.searchConcurrency ?? SIGNAL_SEARCH_CONCURRENCY;
    for (let offset = 0; offset < queries.length; offset += batchSize) {
      if (remaining() < 1_500) break;
      if (delivered >= target || qualifiedCount() >= target) break;
      if (extracted.size >= cap && (delivered >= target || qualifiedCount() >= target)) break;
      const batch = queries.slice(offset, offset + batchSize);
      const searchTimeout = Math.min(
        this.deps.searchTimeoutMs ?? SIGNAL_SEARCH_TIMEOUT_MS,
        Math.max(1_000, remaining()),
      );
      const searches = await mapPool(batch, batchSize, async (item) => {
        if (remaining() < 1_000) return [] as Array<{ hit: WebSearchHit; board: SignalBoard }>;
        queriesAttempted += 1;
        const hits = await this.deps.search.search(
          {
            query: item.query,
            maxResults: 10,
            signal: AbortSignal.timeout(searchTimeout),
            ...(item.timeRange ? { timeRange: item.timeRange } : {}),
          },
          {
            operationId: "discovery-signal",
            traceId: "",
            spaceId: scope?.spaceId ?? "",
            userId: "",
            signal: AbortSignal.timeout(searchTimeout),
          },
        );
        return hits.map((hit) => ({ hit, board: item.board }));
      });

      for (const settled of searches) {
        if (settled.status === "rejected") {
          searchFailures += 1;
          getLogger().warn("discovery searxng query failed", {
            name: settled.reason instanceof Error ? settled.reason.name : "unknown",
          });
          continue;
        }
        for (const row of settled.value) {
          const url = row.hit.url?.trim();
          if (!url || hitsByUrl.has(url)) continue;
          hitsByUrl.set(url, { ...row, score: jobPagePriority(url) });
        }
      }

      const unusedHigh = [...hitsByUrl.values()].filter(
        (row) => !extracted.has(row.hit.url) && row.score >= 40,
      ).length;
      if (unusedHigh > 0 || extracted.size === 0) {
        await extractPending();
      }
    }

    if (hitsByUrl.size === 0 && searchFailures > 0 && searchFailures === queriesAttempted) {
      throw new Error("SearXNG signal search failed");
    }

    // Parse leftover hits we did not extract (snippets only), then one last extract wave if budget remains.
    if (
      extracted.size < cap &&
      remaining() > 1_000 &&
      delivered < target &&
      qualifiedCount() < target
    ) {
      await extractPending();
    }
    for (const row of hitsByUrl.values()) {
      if (found.length >= Math.max(limit * 3, limit)) break;
      if (extracted.has(row.hit.url)) continue;
      const hostBoard = boardOfUrl(row.hit.url, boards) ?? row.board;
      const company = parseJobListing(
        {
          title: row.hit.title,
          url: row.hit.url,
          snippet: row.hit.snippet,
        },
        { signalId, source: hostBoard.source },
      );
      if (!company) continue;
      returned += 1;
      await acceptCompany(company, row.hit.url);
    }

    if (found.length > 0 && scope?.onFound && delivered === 0) {
      const count = await scope.onFound(found);
      if (typeof count === "number") delivered = Math.max(delivered, count);
    }

    const inPlaceCount = found.filter(
      (company) =>
        !criteria.state || inPlace(company, criteria) || (!company.city && !company.state),
    ).length;
    onStats?.({
      returned,
      named: found.length,
      inPlace: inPlaceCount,
      ...(Object.keys(left).length > 0 ? { left } : {}),
    });
    return found.slice(0, Math.max(limit * 2, limit));
  }
}
