import type { EnrichmentJob, PrismaClient } from "@althius/db";
import {
  FREE_EMAIL_DOMAINS,
  reconcileEnrichmentSegments,
  saveCompanyEnrichment,
  takeEnrichmentBatch,
} from "@althius/db";
import {
  parseSearxngUrl,
  SEARXNG_DEFAULT_URL,
  SearxngWebSearchProvider,
} from "./searxng-web-search.js";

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

export function enrichmentQueriesOf(job: {
  legalName: string | null;
  tradeName: string | null;
  emailDomain?: string | null;
  cityName: string | null;
  state: string;
}): string[] {
  const place = [job.cityName, job.state].filter(Boolean).join(" ");
  const primary = job.tradeName?.trim() || job.legalName?.trim();
  if (!primary) return [];
  const corporateDomain = brandMatchedEmailDomain(job);
  const queries: string[] = [
    `"${primary}" ${place}`.trim(),
    `"${primary}" instagram ${place}`.trim(),
    corporateDomain ? `"${corporateDomain}" instagram` : `"${primary}" site oficial`.trim(),
    `"${primary}" linkedin`,
  ];
  return [...new Set(queries)].slice(0, 4);
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const SEGMENT_RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_GAP_MS = 2_500;

export type EnrichmentWorkerOptions = {
  prisma: PrismaClient;
  searxngUrl?: string;
  firecrawlUrl?: string;
  firecrawlKey?: string;
  batchSize?: number;
  gapMs?: number;
  now?: () => Date;
  search?: (query: string) => Promise<EnrichmentHit[]>;
  log?: (message: string, extra?: Record<string, unknown>) => void;
};

/**
 * One tick of the enrichment worker: reconciles weekly segment release (throttled hourly),
 * takes a prioritized batch, searches SearXNG for site + Instagram/LinkedIn/Facebook,
 * stores only verified matches, and spaces requests to avoid self-hosted search rate limits.
 */
export function createCompanyEnrichmentWorker(options: EnrichmentWorkerOptions) {
  const gapMs = options.gapMs ?? DEFAULT_GAP_MS;
  const batchSize = options.batchSize ?? 4;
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
            const hits: EnrichmentHit[] = [];
            for (const query of enrichmentQueriesOf(job)) {
              hits.push(...(await search(query)));
            }
            const fields = fieldsFromHits(hits, job);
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
          await new Promise((resolve) => setTimeout(resolve, gapMs));
        }
      } finally {
        running = false;
      }
      return { processed, found };
    },
  };
}
