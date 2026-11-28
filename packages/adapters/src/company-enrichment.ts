import type {
  EmailDomainCandidate,
  EnrichmentJob,
  PrismaClient,
  WebsiteSocialsRow,
} from "@althius/db";
import {
  FREE_EMAIL_DOMAINS,
  listEnrichmentsMissingSocials,
  listEstablishmentsByEmailDomain,
  reconcileEnrichmentSegments,
  saveCompanyEnrichment,
  takeEnrichmentBatch,
  upsertDiscoveredEnrichment,
} from "@althius/db";
import {
  parseSearxngUrl,
  SEARXNG_DEFAULT_URL,
  SearxngWebSearchProvider,
} from "./searxng-web-search.js";
import { fetchSafeWebText } from "./web-ssrf.js";

const SOCIAL_HOSTS = {
  instagram: /(^|\.)instagram\.com$/i,
  facebook: /(^|\.)(facebook\.com|fb\.com)$/i,
  linkedin: /(^|\.)linkedin\.com$/i,
} as const;

const SKIP_HOST_PATTERNS = [
  // Brazilian CNPJ aggregators, directories, and business listings
  "econodata",
  "casadosdados",
  "cnpj\\.biz",
  "cnpj\\.info",
  "cnpj\\.services",
  "cnpja\\.com",
  "consultacnpj",
  "consultasocio",
  "receitaws",
  "empresite",
  "informecadastral",
  "solutudo",
  "guiamais",
  "telelistas",
  "apontador",
  "escavador",
  "serasa",
  "infoplex",
  "transparencia\\.cc",
  "cadastroempresa",
  "empresasdobrasil",
  "listamais",
  "b2bleads",
  // Reviews, recruiting, legal/professional portals, government
  "gupy\\.io",
  "glassdoor",
  "reclameaqui",
  "jusbrasil",
  "jus\\.com\\.br",
  "migalhas\\.com\\.br",
  "conjur\\.com\\.br",
  "oab\\.org\\.br",
  "crcsp\\.org\\.br",
  "(\\.|^)gov\\.br$",
  "(\\.|^)jus\\.br$",
  // Search, encyclopedias, app stores, marketplaces
  "google\\.",
  "bing\\.",
  "wikipedia\\.",
  "youtube\\.",
  "apple\\.com",
  "play\\.google",
  "yelp\\.",
  "tripadvisor\\.",
  "ifood\\.com\\.br",
  "mercadolivre\\.com\\.br",
] as const;

const SKIP_HOSTS = new RegExp(`(${SKIP_HOST_PATTERNS.join("|")})`, "i");

const FREEMAIL_SET = new Set<string>(FREE_EMAIL_DOMAINS);

const VALID_HOSTNAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)+$/;

/** Legal suffixes and generic Brazilian sector nouns excluded from brand-token matching. */
const GENERIC_TOKENS = new Set([
  "ltda",
  "eireli",
  "limitada",
  "sociedade",
  "simples",
  "unipessoal",
  "empresarial",
  "empresa",
  "empresas",
  "servicos",
  "servico",
  "contabilidade",
  "contabil",
  "contabeis",
  "contador",
  "contadores",
  "assessoria",
  "consultoria",
  "escritorio",
  "advocacia",
  "advogado",
  "advogados",
  "associados",
  "associadas",
  "juridico",
  "juridica",
  "juridicos",
  "comercio",
  "comercial",
  "industria",
  "industrial",
  "solucoes",
  "tecnologia",
  "sistemas",
  "informatica",
  "engenharia",
  "arquitetura",
  "construcao",
  "construcoes",
  "construtora",
  "imobiliaria",
  "imoveis",
  "logistica",
  "transporte",
  "transportes",
  "clinica",
  "medica",
  "odontologica",
  "saude",
  "centro",
  "instituto",
  "escola",
  "educacao",
  "restaurante",
  "lanchonete",
  "alimentos",
  "bebidas",
  "brasil",
  "brasileira",
  "brasileiro",
  "nacional",
  "grupo",
  "gestao",
  "administracao",
  "participacoes",
  "holding",
  "empreendimentos",
  "projetos",
  "digital",
  "online",
  "studio",
  "agencia",
  "marketing",
  "publicidade",
  "propaganda",
  "atendimento",
  "oficial",
  "site",
  "para",
  "como",
  "mais",
  "loja",
]);

export type EnrichmentHit = { url: string; title?: string; snippet?: string };

export type EnrichmentFields = {
  website?: { value: string; source: string; confidence: number };
  instagram?: { value: string; source: string; confidence: number };
  facebook?: { value: string; source: string; confidence: number };
  linkedin?: { value: string; source: string; confidence: number };
};

export type EnrichmentCompanyHint = {
  legalName?: string | null;
  tradeName?: string | null;
  emailDomain?: string | null;
};

type EnrichmentMatchContext = {
  company: EnrichmentCompanyHint;
  tokens: readonly string[];
  corporateDomain: string | undefined;
  fullNames: readonly string[];
};

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return undefined;
  }
}

function registrableLabelOf(host: string): string {
  const clean = host.replace(/^www\./i, "").toLowerCase();
  const stripped = clean.replace(/\.[a-z0-9]{2,4}\.br$/i, "");
  const parts = (stripped !== clean ? stripped : clean.replace(/\.[a-z]{2,10}$/i, "")).split(".");
  return parts[parts.length - 1] ?? "";
}

/** Cleans a social or site URL down to a stable company page, or returns nothing. */
export function canonicalizeEnrichmentUrl(
  url: string,
  kind: "website" | "instagram" | "facebook" | "linkedin",
): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  parsed.hash = "";
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, "");
  if (kind === "instagram") {
    const handle = path.match(/^\/([A-Za-z0-9._]+)$/)?.[1];
    if (!/(^|\.)instagram\.com$/i.test(host) || !handle) return undefined;
    if (/^(p|reel|stories|explore|accounts|legal|about|directory)$/i.test(handle)) {
      return undefined;
    }
    return `https://www.instagram.com/${handle}`;
  }
  if (kind === "facebook") {
    if (!/(^|\.)(facebook\.com|fb\.com)$/i.test(host)) return undefined;
    const handle = path.match(/^\/([^/]+)/)?.[1];
    if (!handle || /^(watch|events|groups|permalink\.php|photo|login|sharer|tr)$/i.test(handle)) {
      return undefined;
    }
    return `https://www.facebook.com/${handle}`;
  }
  if (kind === "linkedin") {
    if (!/(^|\.)linkedin\.com$/i.test(host)) return undefined;
    const match = path.match(/^\/(company|school)\/([^/]+)/i);
    const segment = match?.[1];
    const slug = match?.[2];
    if (!segment || !slug) return undefined;
    return `https://www.linkedin.com/${segment.toLowerCase()}/${slug}`;
  }
  if (
    SKIP_HOSTS.test(host) ||
    SOCIAL_HOSTS.instagram.test(host) ||
    SOCIAL_HOSTS.facebook.test(host) ||
    SOCIAL_HOSTS.linkedin.test(host)
  ) {
    return undefined;
  }
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.search = "";
  if (path === "" || path === "/") parsed.pathname = "/";
  return parsed.toString().replace(/\/$/, "");
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const compact = (value: string) => fold(value).replace(/\s+/g, "");

const isDistinctiveWord = (word: string) =>
  word.length >= 4 && !GENERIC_TOKENS.has(word) && !/^\d+$/.test(word);

/** Extracts distinctive non-generic brand tokens (length >= 4) from trade and legal names. */
export function distinctiveCompanyTokens(company: EnrichmentCompanyHint): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [company.tradeName, company.legalName]) {
    if (!raw) continue;
    for (const word of fold(raw).split(" ")) {
      if (!isDistinctiveWord(word)) continue;
      if (!seen.has(word)) {
        seen.add(word);
        out.push(word);
      }
    }
  }
  return out;
}

/**
 * Returns a normalized corporate Receita emailDomain ONLY when it is a valid non-webmail/non-directory
 * hostname and its registrable label matches the company's distinctive brand tokens (avoiding generic
 * sector domains and unrelated third-party accountant emails).
 */
export function brandMatchedEmailDomain(company: EnrichmentCompanyHint): string | undefined {
  const raw = company.emailDomain
    ?.trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.+$/, "");
  if (!raw || !VALID_HOSTNAME.test(raw) || FREEMAIL_SET.has(raw) || SKIP_HOSTS.test(raw)) {
    return undefined;
  }
  const label = compact(registrableLabelOf(raw));
  if (label.length < 4 || GENERIC_TOKENS.has(label)) return undefined;
  const tokens = distinctiveCompanyTokens(company);
  if (tokens.length === 0) return undefined;
  if (
    tokens.some((token) => label.includes(token) || (token.length >= 5 && token.includes(label)))
  ) {
    return raw;
  }
  const distinctiveSlug = tokens.join("");
  if (
    distinctiveSlug.length >= 5 &&
    (label.includes(distinctiveSlug) || (label.length >= 5 && distinctiveSlug.includes(label)))
  ) {
    return raw;
  }
  return undefined;
}

function socialHandleCompact(url: string): string | undefined {
  const instagram = canonicalizeEnrichmentUrl(url, "instagram");
  if (instagram) return compact(new URL(instagram).pathname.slice(1));
  const facebook = canonicalizeEnrichmentUrl(url, "facebook");
  if (facebook) return compact(new URL(facebook).pathname.slice(1));
  const linkedin = canonicalizeEnrichmentUrl(url, "linkedin");
  if (linkedin) {
    const slug = new URL(linkedin).pathname.split("/")[2] ?? "";
    return compact(slug);
  }
  return undefined;
}

function hitMatchesCompany(
  hit: EnrichmentHit,
  context: EnrichmentMatchContext,
): { matched: boolean; exactDomain: boolean } {
  const host = hostOf(hit.url);
  if (!host) return { matched: false, exactDomain: false };
  const { tokens, corporateDomain, fullNames } = context;

  if (corporateDomain && (host === corporateDomain || host.endsWith(`.${corporateDomain}`))) {
    return { matched: true, exactDomain: true };
  }

  const textHay = fold(`${hit.title ?? ""} ${hit.snippet ?? ""}`);
  const textTokens = new Set(textHay.split(" ").filter(Boolean));
  const fullHay = `${textHay} ${fold(host)}`;
  if (fullNames.some((name) => fullHay.includes(name))) {
    return { matched: true, exactDomain: false };
  }

  if (tokens.length === 0) return { matched: false, exactDomain: false };

  // Social pages match on the canonical profile handle/slug; websites match on the domain label only
  // (never arbitrary news/blog paths like `/artigo/aurora-boreal`).
  const isSocial =
    SOCIAL_HOSTS.instagram.test(host) ||
    SOCIAL_HOSTS.facebook.test(host) ||
    SOCIAL_HOSTS.linkedin.test(host);
  const urlAnchor = isSocial
    ? (socialHandleCompact(hit.url) ?? "")
    : compact(registrableLabelOf(host));
  if (urlAnchor && tokens.some((token) => urlAnchor.includes(token))) {
    return { matched: true, exactDomain: false };
  }

  // Whole-token match in title/snippet: require >= 2 distinctive tokens when multiple exist, or 1 token >= 5 chars.
  const matchedTextTokens = tokens.filter((token) => textTokens.has(token));
  if (tokens.length === 1) {
    return {
      matched: matchedTextTokens.length === 1 && tokens[0]!.length >= 5,
      exactDomain: false,
    };
  }
  return { matched: matchedTextTokens.length >= 2, exactDomain: false };
}

/**
 * Picks verified website and social URLs from search hits, requiring distinctive brand or
 * corporate-domain confirmation (never falling back blindly to an unrelated URL).
 */
export function fieldsFromHits(
  hits: EnrichmentHit[],
  company: EnrichmentCompanyHint,
): EnrichmentFields {
  const tokens = distinctiveCompanyTokens(company);
  const corporateDomain = brandMatchedEmailDomain(company);
  const fullNames = [company.tradeName, company.legalName]
    .map((value) => fold(value ?? ""))
    .filter((value) => value.length >= 5 && value.split(" ").some(isDistinctiveWord));
  const context: EnrichmentMatchContext = { company, tokens, corporateDomain, fullNames };
  const fields: EnrichmentFields = {};

  for (const hit of hits) {
    const match = hitMatchesCompany(hit, context);
    if (!match.matched) continue;
    const source = "searxng";
    const instagram = canonicalizeEnrichmentUrl(hit.url, "instagram");
    if (instagram && !fields.instagram) {
      fields.instagram = { value: instagram, source, confidence: 0.85 };
    }
    const facebook = canonicalizeEnrichmentUrl(hit.url, "facebook");
    if (facebook && !fields.facebook) {
      fields.facebook = { value: facebook, source, confidence: 0.85 };
    }
    const linkedin = canonicalizeEnrichmentUrl(hit.url, "linkedin");
    if (linkedin && !fields.linkedin) {
      fields.linkedin = { value: linkedin, source, confidence: 0.9 };
    }
    const website = canonicalizeEnrichmentUrl(hit.url, "website");
    if (website && (!fields.website || (match.exactDomain && fields.website.confidence < 0.95))) {
      fields.website = {
        value: website,
        source,
        confidence: match.exactDomain ? 0.95 : 0.8,
      };
    }
  }

  if (!fields.website && corporateDomain) {
    fields.website = {
      value: `https://${corporateDomain}`,
      source: "receita_email_domain",
      confidence: 0.85,
    };
  }

  return fields;
}

const GENERIC_SOCIAL_HANDLES = new Set([
  "wix",
  "wordpress",
  "wordpressdotcom",
  "elementor",
  "shopify",
  "rdstation",
  "webflow",
  "squarespace",
  "godaddy",
  "locaweb",
  "hostgator",
  "traytecnologia",
  "nuvemshop",
  "vtex",
  "meta",
  "facebook",
  "instagram",
  "linkedin",
  "google",
  "whatsapp",
  "sharer",
  "sharer.php",
  "share",
  "share.php",
  "intent",
  "home",
  "pages",
  "profile.php",
  "dialog",
  "plugins",
  "policies",
  "privacy",
  "terms",
  "help",
  "about",
  "company",
  "in",
  "tr",
]);

const SOCIAL_URL_RE =
  /https?:\/\/(?:www\.|m\.|br\.)?(?:instagram\.com|facebook\.com|fb\.com|linkedin\.com)\/[^\s"'<>\\)]+/gi;

const LEGAL_SUFFIX_RE =
  /(?:\s*[-–]\s*|\s+)(?:sociedade\s+unipessoal\s+de\s+advocacia|sociedade\s+simples\s+pura|sociedade\s+simples|sociedade\s+individual\s+de\s+advocacia|ltda\.?|eireli|limitada|s\/a|s\.a\.|me|epp)\s*$/i;

/** Returns true when the exact 14-digit CNPJ appears (formatted or bare) in the page HTML. */
export function cnpjFoundInHtml(html: string, cnpj?: string | null): boolean {
  const digits = (cnpj ?? "").replace(/\D/g, "");
  if (digits.length !== 14) return false;
  const formatted = `${digits.slice(0, 2)}\\.?${digits.slice(2, 5)}\\.?${digits.slice(5, 8)}\\/?${digits.slice(8, 12)}-?${digits.slice(12, 14)}`;
  return new RegExp(`(?<!\\d)${formatted}(?!\\d)`).test(html);
}

function isGenericSocialHandle(canonicalUrl: string): boolean {
  try {
    const parts = new URL(canonicalUrl).pathname.split("/").filter(Boolean);
    const handle = (parts[parts.length - 1] ?? "").toLowerCase();
    return handle.length < 2 || GENERIC_SOCIAL_HANDLES.has(handle);
  } catch {
    return true;
  }
}

/**
 * Extracts canonical Instagram, Facebook, and LinkedIn company links from a company's homepage HTML,
 * rejecting website-builder boilerplate links and non-profile URLs.
 */
export function extractSocialLinksFromHtml(
  html: string,
  options?: { expectedCnpj?: string | null },
): {
  fields: Pick<EnrichmentFields, "instagram" | "facebook" | "linkedin">;
  cnpjMatched: boolean;
} {
  const normalized = html.replace(/\\\//g, "/");
  const cnpjMatched = cnpjFoundInHtml(normalized, options?.expectedCnpj);
  const confidence = cnpjMatched ? 0.95 : 0.9;
  const source = "website_html";
  const fields: Pick<EnrichmentFields, "instagram" | "facebook" | "linkedin"> = {};

  for (const match of normalized.matchAll(SOCIAL_URL_RE)) {
    const raw = match[0].replace(/(?:&quot;|&amp;|[,.;)\\])+$/gi, "");
    if (!fields.instagram) {
      const ig = canonicalizeEnrichmentUrl(raw, "instagram");
      if (ig && !isGenericSocialHandle(ig)) {
        fields.instagram = { value: ig, source, confidence };
      }
    }
    if (!fields.facebook) {
      const fb = canonicalizeEnrichmentUrl(raw, "facebook");
      if (fb && !isGenericSocialHandle(fb)) {
        fields.facebook = { value: fb, source, confidence };
      }
    }
    if (!fields.linkedin) {
      const li = canonicalizeEnrichmentUrl(raw, "linkedin");
      if (li && !isGenericSocialHandle(li)) {
        fields.linkedin = { value: li, source, confidence };
      }
    }
    if (fields.instagram && fields.facebook && fields.linkedin) break;
  }

  return { fields, cnpjMatched };
}

export type HomepageFetchResult = {
  url: string;
  body: string;
  contentType: string | null;
};

export type HomepageFetcher = (
  url: string,
  options: { timeoutMs: number; maxBytes: number },
) => Promise<HomepageFetchResult>;

export type HomepageSocialsResult = {
  finalUrl: string;
  cnpjMatched: boolean;
  fields: Pick<EnrichmentFields, "instagram" | "facebook" | "linkedin">;
};

const HOMEPAGE_TIMEOUT_MS = 6_000;
const HOMEPAGE_MAX_BYTES = 256 * 1024;

const defaultHomepageFetcher: HomepageFetcher = (url, opts) =>
  fetchSafeWebText(url, {
    timeoutMs: opts.timeoutMs,
    maxBytes: opts.maxBytes,
    truncate: true,
    maxRedirects: 3,
    allowedPorts: [80, 443],
    headers: { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
  });

/**
 * Fetches a company's homepage over SSRF-safe HTTP(S) and extracts canonical social links
 * and optional CNPJ confirmation. Returns undefined on unreachable, blocked, or non-HTML pages.
 */
export async function fetchHomepageSocials(
  websiteUrl: string,
  options: {
    expectedCnpj?: string | null;
    timeoutMs?: number;
    allowHttpFallback?: boolean;
    fetchPage?: HomepageFetcher;
  } = {},
): Promise<HomepageSocialsResult | undefined> {
  const fetcher = options.fetchPage ?? defaultHomepageFetcher;
  const timeoutMs = options.timeoutMs ?? HOMEPAGE_TIMEOUT_MS;
  const normalizedUrl = /^https?:\/\//i.test(websiteUrl) ? websiteUrl : `https://${websiteUrl}`;
  const candidates = [normalizedUrl];
  if ((options.allowHttpFallback ?? true) && /^https:\/\//i.test(normalizedUrl)) {
    candidates.push(normalizedUrl.replace(/^https:\/\//i, "http://"));
  }

  let page: HomepageFetchResult | undefined;
  for (const candidate of candidates) {
    try {
      page = await fetcher(candidate, { timeoutMs, maxBytes: HOMEPAGE_MAX_BYTES });
      break;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (/private|internal|metadata|egress|not allowed/i.test(msg)) return undefined;
    }
  }
  if (!page) return undefined;
  if (page.contentType && !/html|xhtml|xml|text\/plain/i.test(page.contentType)) return undefined;

  const finalHost = hostOf(page.url);
  if (!finalHost || SKIP_HOSTS.test(finalHost)) return undefined;

  const canonicalFinal = canonicalizeEnrichmentUrl(page.url, "website");
  if (!canonicalFinal) return undefined;

  const extracted = extractSocialLinksFromHtml(page.body, { expectedCnpj: options.expectedCnpj });
  return {
    finalUrl: canonicalFinal,
    cnpjMatched: extracted.cnpjMatched,
    fields: extracted.fields,
  };
}

/** Picks the cleanest company brand phrase for search (prefers trade name, strips trailing legal suffixes). */
export function brandQueryPhrase(company: {
  legalName: string | null;
  tradeName: string | null;
}): string {
  const trade = company.tradeName?.trim();
  if (trade && fold(trade).split(" ").some(isDistinctiveWord)) {
    return trade;
  }
  const legal = company.legalName?.trim() ?? trade ?? "";
  if (!legal) return "";
  let stripped = legal;
  for (let i = 0; i < 3; i += 1) {
    const next = stripped.replace(LEGAL_SUFFIX_RE, "").trim();
    if (next === stripped) break;
    stripped = next;
  }
  return stripped && fold(stripped).split(" ").some(isDistinctiveWord) ? stripped : legal;
}

export function enrichmentQueriesOf(job: {
  legalName: string | null;
  tradeName: string | null;
  emailDomain?: string | null;
  cityName: string | null;
  state: string;
}): string[] {
  const place = [job.cityName, job.state].filter(Boolean).join(" ");
  const phrase = brandQueryPhrase(job);
  if (!phrase) return [];
  const queries: string[] = [`"${phrase}" ${place}`.trim(), `${phrase} instagram ${place}`.trim()];
  return [...new Set(queries)];
}

function mergeEnrichmentFields(base: EnrichmentFields, extra: EnrichmentFields): EnrichmentFields {
  return {
    website: base.website ?? extra.website,
    instagram: base.instagram ?? extra.instagram,
    facebook: base.facebook ?? extra.facebook,
    linkedin: base.linkedin ?? extra.linkedin,
  };
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const SEGMENT_RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_GAP_MS = 1_000;

export type EnrichmentWorkerOptions = {
  prisma: PrismaClient;
  searxngUrl?: string;
  firecrawlUrl?: string;
  firecrawlKey?: string;
  batchSize?: number;
  gapMs?: number;
  now?: () => Date;
  search?: (query: string) => Promise<EnrichmentHit[]>;
  fetchPage?: HomepageFetcher;
  log?: (message: string, extra?: Record<string, unknown>) => void;
};

/**
 * One tick of the enrichment worker: reconciles weekly segment release (throttled hourly),
 * takes a prioritized batch, checks corporate emailDomain + homepage HTML first, uses adaptive
 * SearXNG queries (1–2 instead of 4) only for missing fields, and stores verified matches.
 */
export function createCompanyEnrichmentWorker(options: EnrichmentWorkerOptions) {
  const gapMs = options.gapMs ?? DEFAULT_GAP_MS;
  const batchSize = options.batchSize ?? 8;
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (() => {});
  let running = false;
  let lastSegmentCheckAt = 0;

  const search =
    options.search ??
    (async (query: string): Promise<EnrichmentHit[]> => {
      const provider = new SearxngWebSearchProvider({
        baseUrl: parseSearxngUrl(
          options.searxngUrl ?? process.env.SEARXNG_URL ?? SEARXNG_DEFAULT_URL,
        ),
      });
      const hits = await provider.search(
        { query, maxResults: 10 },
        {
          operationId: "company-enrichment",
          traceId: "company-enrichment",
          spaceId: "system",
          userId: "system",
          signal: AbortSignal.timeout(20_000),
        },
      );
      return hits.map((hit) => ({ url: hit.url, title: hit.title, snippet: hit.snippet }));
    });

  const reconcileSegments = async () => {
    const current = now();
    if (current.getTime() - lastSegmentCheckAt < SEGMENT_RECONCILE_INTERVAL_MS) {
      return;
    }
    const res = await reconcileEnrichmentSegments(options.prisma, { now: current });
    lastSegmentCheckAt = current.getTime();
    if (res.enabledSegment || res.enqueuedSegments.length > 0) {
      log("company enrichment segments reconciled", res);
    }
  };

  return {
    async tick(): Promise<{ processed: number; found: number }> {
      if (running) return { processed: 0, found: 0 };
      running = true;
      let processed = 0;
      let found = 0;
      try {
        await reconcileSegments().catch((error: unknown) => {
          log("company enrichment segment reconcile failed", {
            message: error instanceof Error ? error.message : String(error),
          });
        });
        const batch: EnrichmentJob[] = await takeEnrichmentBatch(options.prisma, batchSize);
        for (const job of batch) {
          processed += 1;
          try {
            let fields: EnrichmentFields = {};
            let fetchedHost: string | undefined;
            let didSearch = false;

            const corporateDomain = brandMatchedEmailDomain(job);
            if (corporateDomain) {
              const home = await fetchHomepageSocials(`https://${corporateDomain}`, {
                expectedCnpj: job.cnpj,
                fetchPage: options.fetchPage,
              });
              if (home) {
                fetchedHost = hostOf(home.finalUrl);
                fields = mergeEnrichmentFields(fields, {
                  website: {
                    value: home.finalUrl,
                    source: "receita_email_domain",
                    confidence: home.cnpjMatched ? 0.98 : 0.9,
                  },
                  ...home.fields,
                });
              }
            }

            const queries = enrichmentQueriesOf(job);
            if (!fields.website && queries[0]) {
              didSearch = true;
              const hits = await search(queries[0]);
              fields = mergeEnrichmentFields(fields, fieldsFromHits(hits, job));
            }

            if (fields.website && hostOf(fields.website.value) !== fetchedHost) {
              const home = await fetchHomepageSocials(fields.website.value, {
                expectedCnpj: job.cnpj,
                fetchPage: options.fetchPage,
              });
              if (home) {
                if (home.cnpjMatched && fields.website.confidence < 0.98) {
                  fields.website = { ...fields.website, confidence: 0.98 };
                }
                fields = mergeEnrichmentFields(fields, home.fields);
              }
            }

            if (!fields.instagram && queries[1]) {
              didSearch = true;
              const hits = await search(queries[1]);
              fields = mergeEnrichmentFields(fields, fieldsFromHits(hits, job));
            }

            if (!fields.website && corporateDomain) {
              fields.website = {
                value: `https://${corporateDomain}`,
                source: "receita_email_domain",
                confidence: 0.85,
              };
            }

            const any = Boolean(
              fields.website || fields.instagram || fields.facebook || fields.linkedin,
            );
            if (any) found += 1;
            await saveCompanyEnrichment(options.prisma, {
              cnpj: job.cnpj,
              root: job.root,
              segment: job.segment,
              status: "done",
              website: fields.website,
              instagram: fields.instagram,
              facebook: fields.facebook,
              linkedin: fields.linkedin,
              nextCheckAt: new Date(now().getTime() + MONTH_MS),
            });
            if (didSearch && gapMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, gapMs));
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const captcha = /captcha|429|too many|blocked/i.test(message);
            log("enrichment failed", { cnpj: job.cnpj, message });
            await saveCompanyEnrichment(options.prisma, {
              cnpj: job.cnpj,
              root: job.root,
              segment: job.segment,
              status: captcha ? "pending" : "failed",
              lastError: message.slice(0, 300),
              nextCheckAt: new Date(now().getTime() + (captcha ? 60 * 60 * 1000 : MONTH_MS)),
            });
            if (captcha) break;
          }
        }
      } finally {
        running = false;
      }
      return { processed, found };
    },
  };
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let index = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (index < items.length) {
        const current = items[index];
        index += 1;
        if (current !== undefined) await worker(current);
      }
    }),
  );
}

export type BackfillWebsiteSocialsStats = {
  scanned: number;
  fetched: number;
  updated: number;
  instagramAdded: number;
  facebookAdded: number;
  linkedinAdded: number;
  lastCnpj: string;
};

/**
 * Backfills Instagram, Facebook, and LinkedIn by fetching the homepages of companies in
 * `company_enrichments` that already have a website, without touching SearXNG or overwriting values.
 */
export async function backfillWebsiteSocials(options: {
  prisma: PrismaClient;
  afterCnpj?: string;
  limit?: number;
  pageSize?: number;
  concurrency?: number;
  dryRun?: boolean;
  fetchPage?: HomepageFetcher;
  onPage?: (stats: BackfillWebsiteSocialsStats) => void;
}): Promise<BackfillWebsiteSocialsStats> {
  const stats: BackfillWebsiteSocialsStats = {
    scanned: 0,
    fetched: 0,
    updated: 0,
    instagramAdded: 0,
    facebookAdded: 0,
    linkedinAdded: 0,
    lastCnpj: options.afterCnpj ?? "",
  };
  const pageSize = options.pageSize ?? 200;
  const concurrency = options.concurrency ?? 12;

  while (options.limit === undefined || stats.scanned < options.limit) {
    const remaining =
      options.limit === undefined ? pageSize : Math.min(pageSize, options.limit - stats.scanned);
    const rows: WebsiteSocialsRow[] = await listEnrichmentsMissingSocials(options.prisma, {
      afterCnpj: stats.lastCnpj,
      limit: remaining,
    });
    if (rows.length === 0) break;

    await runWithConcurrency(rows, concurrency, async (row) => {
      stats.scanned += 1;
      const home = await fetchHomepageSocials(row.website, {
        expectedCnpj: row.cnpj,
        fetchPage: options.fetchPage,
      });
      if (!home) return;
      stats.fetched += 1;
      const instagram = row.instagram ? undefined : home.fields.instagram;
      const facebook = row.facebook ? undefined : home.fields.facebook;
      const linkedin = row.linkedin ? undefined : home.fields.linkedin;
      if (!instagram && !facebook && !linkedin) return;

      if (!options.dryRun) {
        await saveCompanyEnrichment(options.prisma, {
          cnpj: row.cnpj,
          root: row.root,
          segment: row.segment,
          status: "done",
          instagram,
          facebook,
          linkedin,
          nextCheckAt: new Date(Date.now() + MONTH_MS),
        });
      }
      stats.updated += 1;
      if (instagram) stats.instagramAdded += 1;
      if (facebook) stats.facebookAdded += 1;
      if (linkedin) stats.linkedinAdded += 1;
    });

    stats.lastCnpj = rows[rows.length - 1]!.cnpj;
    options.onPage?.({ ...stats });
  }

  return stats;
}

export type EmailDomainSweepStats = {
  rowsScanned: number;
  domainsChecked: number;
  domainsSkippedShared: number;
  domainsLive: number;
  companiesUpserted: number;
  instagramAdded: number;
  facebookAdded: number;
  linkedinAdded: number;
  cnpjVerified: number;
  afterDomain: string;
  afterRoot: string;
};

/**
 * Layer 1 nationwide sweep: walks active Receita establishments with corporate email domains in
 * index order, deduplicates and filters out shared accountant domains, fetches each live company
 * homepage once, extracts social links + CNPJ confirmation, and persists only verified hits.
 */
export async function sweepReceitaEmailDomains(options: {
  prisma: PrismaClient;
  afterDomain?: string;
  afterRoot?: string;
  limitDomains?: number;
  pageSize?: number;
  concurrency?: number;
  maxRootsPerDomain?: number;
  dryRun?: boolean;
  fetchPage?: HomepageFetcher;
  onPage?: (stats: EmailDomainSweepStats) => void;
}): Promise<EmailDomainSweepStats> {
  const stats: EmailDomainSweepStats = {
    rowsScanned: 0,
    domainsChecked: 0,
    domainsSkippedShared: 0,
    domainsLive: 0,
    companiesUpserted: 0,
    instagramAdded: 0,
    facebookAdded: 0,
    linkedinAdded: 0,
    cnpjVerified: 0,
    afterDomain: options.afterDomain ?? "",
    afterRoot: options.afterRoot ?? "",
  };
  const pageSize = options.pageSize ?? 500;
  const concurrency = options.concurrency ?? 20;
  const maxRootsPerDomain = options.maxRootsPerDomain ?? 5;
  let skippedSharedDomain = "";
  const domainRootsSeen = new Map<string, Set<string>>();

  while (options.limitDomains === undefined || stats.domainsChecked < options.limitDomains) {
    const rows: EmailDomainCandidate[] = await listEstablishmentsByEmailDomain(options.prisma, {
      afterDomain: stats.afterDomain,
      afterRoot: stats.afterRoot,
      limit: pageSize,
    });
    if (rows.length === 0) break;
    stats.rowsScanned += rows.length;

    const groups = new Map<string, EmailDomainCandidate[]>();
    for (const row of rows) {
      const domain = row.emailDomain
        .trim()
        .toLowerCase()
        .replace(/^www\./, "")
        .replace(/\.+$/, "");
      if (
        !domain ||
        FREEMAIL_SET.has(domain) ||
        SKIP_HOSTS.test(domain) ||
        domain === skippedSharedDomain
      ) {
        continue;
      }
      let roots = domainRootsSeen.get(domain);
      if (!roots) {
        roots = new Set();
        domainRootsSeen.set(domain, roots);
      }
      roots.add(row.root);
      if (roots.size > maxRootsPerDomain) {
        skippedSharedDomain = domain;
        groups.delete(domain);
        stats.domainsSkippedShared += 1;
        continue;
      }
      const list = groups.get(domain) ?? [];
      list.push(row);
      groups.set(domain, list);
    }

    // Keep memory bounded: only the last domain in sorted index order can span into the next page.
    const lastRow = rows[rows.length - 1]!;
    const lastDomain = lastRow.emailDomain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.+$/, "");
    for (const key of domainRootsSeen.keys()) {
      if (key !== lastDomain) domainRootsSeen.delete(key);
    }

    const domainEntries: Array<{ domain: string; matched: EmailDomainCandidate[] }> = [];
    let truncatedByLimit = false;
    for (const [domain, candidates] of groups) {
      const matched = candidates.filter(
        (c) =>
          (!c.alreadyHasWebsite || !c.alreadyHasInstagram) &&
          brandMatchedEmailDomain({
            legalName: c.legalName,
            tradeName: c.tradeName,
            emailDomain: domain,
          }) !== undefined,
      );
      if (matched.length === 0) continue;
      if (
        options.limitDomains !== undefined &&
        stats.domainsChecked + domainEntries.length >= options.limitDomains
      ) {
        truncatedByLimit = true;
        break;
      }
      domainEntries.push({ domain, matched });
    }

    await runWithConcurrency(domainEntries, concurrency, async ({ domain, matched }) => {
      stats.domainsChecked += 1;
      const primaryCnpj = matched[0]!.cnpj;
      const home = await fetchHomepageSocials(`https://${domain}`, {
        expectedCnpj: primaryCnpj,
        fetchPage: options.fetchPage,
      });
      if (!home) return;
      stats.domainsLive += 1;
      if (home.cnpjMatched) stats.cnpjVerified += 1;

      for (const company of matched) {
        const websiteField = {
          value: home.finalUrl,
          source: "receita_email_domain",
          confidence: home.cnpjMatched ? 0.98 : 0.9,
        };
        if (!options.dryRun) {
          await upsertDiscoveredEnrichment(options.prisma, {
            cnpj: company.cnpj,
            root: company.root,
            segment: "receita_email_domain",
            website: websiteField,
            instagram: home.fields.instagram,
            facebook: home.fields.facebook,
            linkedin: home.fields.linkedin,
            nextCheckAt: new Date(Date.now() + MONTH_MS),
          });
        }
        stats.companiesUpserted += 1;
        if (home.fields.instagram) stats.instagramAdded += 1;
        if (home.fields.facebook) stats.facebookAdded += 1;
        if (home.fields.linkedin) stats.linkedinAdded += 1;
      }
    });

    const lastProcessed =
      truncatedByLimit && domainEntries.length > 0
        ? domainEntries[domainEntries.length - 1]!.matched.at(-1)!
        : lastRow;
    stats.afterDomain = lastProcessed.emailDomain;
    stats.afterRoot = lastProcessed.root;
    options.onPage?.({ ...stats });
    if (truncatedByLimit) break;
  }

  return stats;
}
