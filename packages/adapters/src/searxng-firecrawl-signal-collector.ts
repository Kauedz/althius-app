import { createHash, randomUUID } from "node:crypto";
import type {
  AdapterContext,
  WebProvider,
  WebSearchHit,
  WebSearchProvider,
} from "@althius/adapter-kit";
import { MAX_INVESTIGATION_PAGES_PER_SEARCH } from "@althius/contracts";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import type { CompanySearchVariant } from "./company-search-variants.js";
import { companySearchVariants, evaluateEntityRelevance } from "./company-search-variants.js";
import type { CostReport } from "./enrichment.js";
import type { PageExtractor } from "./firecrawl-client.js";
import { createFirecrawlExtractor } from "./firecrawl-client.js";
import { SEARXNG_DEFAULT_URL, SearxngWebSearchProvider } from "./searxng-web-search.js";
import type {
  CallTag,
  SignalCollectorProvider,
  SignalEvidence,
  SignalTarget,
  SourceResult,
} from "./treg-signal-collector.js";
import { SearxngCircuitBreaker } from "./web-search-discovery.js";

/** Maximum search hits considered per round for one signal check. */
const MAX_SIGNAL_SEARCH_HITS = 8;
/** Maximum candidate pages extracted via Firecrawl/HTTP per signal check (protects VPS RAM). */
const MAX_SIGNAL_EXTRACTED_PAGES = 3;
/** Maximum search attempts across strategies and engines before concluding empty. */
const MAX_SEARCH_ATTEMPTS = 5;
/** Timeout per search engine query. */
const SIGNAL_SEARCH_TIMEOUT_MS = 8_000;
/** Maximum snippet length kept per signal item. */
const SIGNAL_SNIPPET_MAX = 500;
/** Hard recency sanity horizon (days) inside the loop so 2024 articles never short-circuit retries. */
const LOOP_RECENCY_HORIZON_DAYS = 180;
const DAY_MS = 86_400_000;

/**
 * Sources that self-hosted SearXNG + Firecrawl + fallback WebProvider can collect natively
 * at zero platform cost, without requiring Apify/Gupy or Treg connectors.
 */
export const SEARXNG_FIRECRAWL_SIGNAL_SOURCES: ReadonlySet<SignalSourceId> = new Set([
  "news",
  "web",
  "serp",
  "maps-reviews",
  "linkedin-jobs",
  "gupy-jobs",
  "reclame-aqui",
  "meta-ads",
  "google-ads",
  "linkedin-posts",
]);

function dedupeKeyOf(sourceId: SignalSourceId, url: string | null, title: string): string {
  const basis = url ? url.replace(/[?#].*$/, "").toLowerCase() : title.toLowerCase();
  return `${sourceId}:${createHash("sha256").update(basis).digest("hex").slice(0, 16)}`;
}

const MONTH_NAME_MAP: Record<string, number> = {
  // English short & full
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  // Portuguese short & full (accent-stripped)
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  marco: 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  junho: 6,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  novembro: 11,
  dez: 12,
  dezembro: 12,
};

function formatYmd(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() + 1 !== month ||
    candidate.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Extracts a real ISO date (`YYYY-MM-DD`) from extracted Markdown or search snippets.
 * Recognizes ISO, DD/MM/YYYY, English (`Mar 5, 2025`, `Sep 27, 2024`, `5 Nov 2025`),
 * Portuguese (`5 de março de 2025`, `1º de dezembro de 2026`), and relative expressions
 * (`há 3 dias`, `2 days ago`, `ontem`, `yesterday`).
 */
export function extractPublishedDate(text: string, now: Date = new Date()): string | null {
  if (!text) return null;

  // 1. ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const formatted = formatYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (formatted) return formatted;
  }

  // 2. DD/MM/YYYY
  const brMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/(20\d{2})\b/);
  if (brMatch?.[1] && brMatch[2] && brMatch[3]) {
    const formatted = formatYmd(Number(brMatch[3]), Number(brMatch[2]), Number(brMatch[1]));
    if (formatted) return formatted;
  }

  const normalized = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

  // 3. English "Mar 5, 2025" / "Sep 27, 2024" / "November 5, 2025"
  const enMonthFirst = normalized.match(
    /\b([a-z]{3,9})\.?\s+([0-3]?\d)(?:st|nd|rd|th)?,\s*(20\d{2})\b/,
  );
  if (enMonthFirst?.[1] && enMonthFirst[2] && enMonthFirst[3]) {
    const month = MONTH_NAME_MAP[enMonthFirst[1]];
    if (month) {
      const formatted = formatYmd(Number(enMonthFirst[3]), month, Number(enMonthFirst[2]));
      if (formatted) return formatted;
    }
  }

  // 4. Portuguese "5 de marco de 2025" / "1o de dezembro de 2026" / "27 de set. de 2024"
  const ptVerbose = normalized.match(
    /\b([0-3]?\d)[º°o]?\s+de\s+([a-z]{3,9})\.?\s+de\s+(20\d{2})\b/,
  );
  if (ptVerbose?.[1] && ptVerbose[2] && ptVerbose[3]) {
    const month = MONTH_NAME_MAP[ptVerbose[2]];
    if (month) {
      const formatted = formatYmd(Number(ptVerbose[3]), month, Number(ptVerbose[1]));
      if (formatted) return formatted;
    }
  }

  // 5. Day-first "5 Mar 2025" / "27 Sep 2024"
  const dayFirst = normalized.match(/\b([0-3]?\d)\s+([a-z]{3,9})\.?\s+(20\d{2})\b/);
  if (dayFirst?.[1] && dayFirst[2] && dayFirst[3]) {
    const month = MONTH_NAME_MAP[dayFirst[2]];
    if (month) {
      const formatted = formatYmd(Number(dayFirst[3]), month, Number(dayFirst[1]));
      if (formatted) return formatted;
    }
  }

  // 6. Relative dates ("há 3 dias", "2 weeks ago", "ontem", "yesterday", "hoje", "today")
  const relPt = normalized.match(
    /\bha\s+(\d{1,3})\s+(hora|horas|dia|dias|semana|semanas|mes|meses)\b/,
  );
  if (relPt?.[1] && relPt[2]) {
    const n = Number(relPt[1]);
    const unit = relPt[2];
    const deltaDays = unit.startsWith("hora")
      ? 0
      : unit.startsWith("dia")
        ? n
        : unit.startsWith("semana")
          ? n * 7
          : n * 30;
    return new Date(now.getTime() - deltaDays * DAY_MS).toISOString().slice(0, 10);
  }
  const relEn = normalized.match(
    /\b(\d{1,3})\s+(hour|hours|day|days|week|weeks|month|months)\s+ago\b/,
  );
  if (relEn?.[1] && relEn[2]) {
    const n = Number(relEn[1]);
    const unit = relEn[2];
    const deltaDays = unit.startsWith("hour")
      ? 0
      : unit.startsWith("day")
        ? n
        : unit.startsWith("week")
          ? n * 7
          : n * 30;
    return new Date(now.getTime() - deltaDays * DAY_MS).toISOString().slice(0, 10);
  }
  if (/\b(ontem|yesterday)\b/.test(normalized)) {
    return new Date(now.getTime() - DAY_MS).toISOString().slice(0, 10);
  }

  return null;
}

interface SearchAttemptPlan {
  strategy: string;
  query: string;
}

function buildSourceAttemptPlans(
  source: SignalSourceId,
  target: SignalTarget,
): SearchAttemptPlan[] {
  const variants = companySearchVariants(target);
  const primary = variants[0] ?? {
    strategy: "short_legal_name" as const,
    term: target.name.trim(),
    quoted: true,
  };
  const secondary = variants[1];
  const domainVariant = variants.find((v) => v.strategy === "domain");
  const topic = target.topic?.trim() ? ` ${target.topic.trim()}` : "";
  const fmt = (v: CompanySearchVariant) => (v.quoted ? `"${v.term}"` : v.term);

  const plans: SearchAttemptPlan[] = [];
  const push = (strategy: string, query: string) => {
    const clean = query.trim();
    if (!clean || plans.some((p) => p.query.toLowerCase() === clean.toLowerCase())) return;
    plans.push({ strategy, query: clean });
  };

  switch (source) {
    case "gupy-jobs": {
      // Board hostnames as keywords (never `site:` which triggers CAPTCHA on SearXNG).
      push("gupy_board", `${fmt(primary)} gupy.io vagas${topic}`);
      push(
        "br_job_boards",
        `${fmt(primary)} vagas vagas.com.br indeed.com.br infojobs.com.br${topic}`,
      );
      if (secondary)
        push(`gupy_${secondary.strategy}`, `${fmt(secondary)} vagas gupy.io solides.jobs`);
      if (domainVariant) push("domain_careers", `${domainVariant.term} carreiras vagas`);
      break;
    }
    case "linkedin-jobs": {
      push("linkedin_jobs_board", `${fmt(primary)} linkedin.com/jobs vagas${topic}`);
      push("gupy_fallback_board", `${fmt(primary)} vagas gupy.io indeed.com.br${topic}`);
      if (secondary)
        push(`jobs_${secondary.strategy}`, `${fmt(secondary)} vagas emprego Brasil${topic}`);
      if (domainVariant) push("domain_careers", `${domainVariant.term} trabalhe conosco vagas`);
      break;
    }
    case "reclame-aqui": {
      push("reclame_aqui_primary", `${fmt(primary)} reclameaqui.com.br reclamações`);
      if (secondary)
        push(`reclame_aqui_${secondary.strategy}`, `${fmt(secondary)} reclameaqui.com.br`);
      break;
    }
    case "meta-ads": {
      push("meta_ads_library", `${fmt(primary)} facebook.com/ads/library anúncios`);
      if (domainVariant) push("meta_ads_domain", `${domainVariant.term} facebook.com/ads/library`);
      break;
    }
    case "google-ads": {
      push("google_ads_transparency", `${fmt(primary)} adstransparency.google.com`);
      if (domainVariant)
        push("google_ads_domain", `${domainVariant.term} adstransparency.google.com`);
      break;
    }
    case "linkedin-posts": {
      push("linkedin_posts_primary", `${fmt(primary)} linkedin.com/posts Brasil${topic}`);
      if (secondary)
        push(`linkedin_posts_${secondary.strategy}`, `${fmt(secondary)} linkedin.com/company`);
      break;
    }
    case "maps-reviews": {
      for (const variant of variants.slice(0, 3)) {
        push(variant.strategy, `${fmt(variant)} avaliações google maps`);
      }
      break;
    }
    case "news": {
      for (const variant of variants.slice(0, 3)) {
        const brAnchor =
          variant.strategy !== "domain" && variant.strategy !== "cnpj" ? " Brasil" : "";
        push(variant.strategy, `${fmt(variant)}${topic || " notícias"}${brAnchor}`);
      }
      break;
    }
    default: {
      for (const variant of variants.slice(0, 3)) {
        const brAnchor =
          variant.strategy !== "domain" && variant.strategy !== "cnpj" ? " Brasil" : "";
        push(variant.strategy, `${fmt(variant)}${topic}${brAnchor}`);
      }
      break;
    }
  }

  return plans.slice(0, MAX_SEARCH_ATTEMPTS);
}

/** Builds a focused pt-BR SearXNG query for a company + signal source (primary variant). */
export function buildSignalSearchQuery(source: SignalSourceId, target: SignalTarget): string {
  return buildSourceAttemptPlans(source, target)[0]?.query ?? target.name.trim();
}

/** Picks the most relevant snippet window from extracted Markdown for the company/topic. */
function bestSnippetFromMarkdown(markdown: string, target: SignalTarget, fallback: string): string {
  const clean = markdown
    .split("\n")
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .filter((line) => line.length >= 25);
  const needles = [target.name, ...(target.topic ? target.topic.split(/\s+/) : [])]
    .map((word) => word.trim().toLowerCase())
    .filter((word) => word.length >= 3);
  const matching = clean.find((line) => {
    const lower = line.toLowerCase();
    return needles.some((needle) => lower.includes(needle));
  });
  const chosen = matching ?? clean[0] ?? fallback;
  return chosen.slice(0, SIGNAL_SNIPPET_MAX);
}

/** Adapts a `WebProvider` (e.g. KeylessHttpWebProvider) into a `WebSearchProvider` as Engine #2. */
export function webProviderAsSearchEngine(web: Pick<WebProvider, "search">): WebSearchProvider {
  return {
    describe: () => ({
      id: "web-fallback",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, keyless: true, native: false },
    }),
    async search(request, context) {
      const results = await web.search(
        {
          query: request.query,
          maxResults: request.maxResults ?? MAX_SIGNAL_SEARCH_HITS,
          ...(request.timeRange ? { timeRange: request.timeRange } : {}),
          ...(request.signal ? { signal: request.signal } : {}),
        },
        context,
      );
      return results.map((item) => ({
        url: item.url,
        title: item.title,
        snippet: item.snippet,
        engine: item.engine ?? "web-fallback",
      }));
    },
  };
}

function isHitFreshEnoughForLoop(hit: Pick<WebSearchHit, "title" | "snippet">, now: Date): boolean {
  const parsed = extractPublishedDate(`${hit.title} ${hit.snippet}`, now);
  if (!parsed) return true;
  const ageDays = Math.floor((now.getTime() - Date.parse(parsed)) / DAY_MS);
  return !Number.isFinite(ageDays) || ageDays <= LOOP_RECENCY_HORIZON_DAYS;
}

function hitMatchesSourceAndEntity(
  hit: WebSearchHit,
  source: SignalSourceId,
  target: SignalTarget,
  now: Date,
): boolean {
  if (!isHitFreshEnoughForLoop(hit, now)) return false;
  // Evaluate entity relevance across all open-web sources so garbage hits never stop the retry loop.
  const relevance = evaluateEntityRelevance(
    {
      sourceId: "news",
      url: hit.url,
      title: hit.title,
      snippet: hit.snippet,
    },
    target,
  );
  if (!relevance.relevant) return false;
  if (source === "reclame-aqui") {
    return (
      /reclameaqui\.com\.br/i.test(hit.url) || /reclame\s*aqui/i.test(`${hit.title} ${hit.snippet}`)
    );
  }
  return true;
}

export type SearxngFirecrawlSignalCollectorOptions = {
  search: WebSearchProvider;
  /** Optional second web search engine (e.g. KeylessHttpWebProvider) used automatically when Engine #1 yields 0 valid hits. */
  fallbackSearch?: WebSearchProvider | undefined;
  extractor?: PageExtractor | undefined;
  breaker?: SearxngCircuitBreaker;
  timeoutMs?: number;
  maxExtractedPages?: number;
  now?: () => Date;
};

/**
 * Dual-engine self-hosted signal collector:
 * - Engine #1: SearXNG (`language=pt-BR`) across expanded strategies/boards (news, jobs/Gupy/LinkedIn,
 *   Reclame Aqui, ads, posts, reviews) + direct company `/carreiras` extraction via Firecrawl.
 * - Engine #2: fallback `WebProvider` (`KeylessHttpWebProvider` / configured provider) automatically
 *   triggered when Engine #1 errors, trips CAPTCHA, or yields zero entity-relevant hits.
 * - Iterative loop: evaluates entity relevance & date inside the loop so irrelevant hits (e.g. ASUS,
 *   TheServerSide, French homonyms) never short-circuit retries before trying the next strategy/engine.
 */
export class SearxngFirecrawlSignalCollector implements SignalCollectorProvider {
  private readonly search: WebSearchProvider;
  private readonly fallbackSearch: WebSearchProvider | undefined;
  private readonly extractor: PageExtractor;
  private readonly breaker: SearxngCircuitBreaker;
  private readonly timeoutMs: number;
  private readonly maxExtractedPages: number;
  private readonly now: () => Date;

  constructor(options: SearxngFirecrawlSignalCollectorOptions) {
    this.search = options.search;
    this.fallbackSearch = options.fallbackSearch;
    this.extractor = options.extractor ?? createFirecrawlExtractor();
    this.breaker = options.breaker ?? new SearxngCircuitBreaker();
    this.timeoutMs = options.timeoutMs ?? SIGNAL_SEARCH_TIMEOUT_MS;
    this.maxExtractedPages = Math.max(
      0,
      Math.min(
        MAX_INVESTIGATION_PAGES_PER_SEARCH,
        options.maxExtractedPages ?? MAX_SIGNAL_EXTRACTED_PAGES,
      ),
    );
    this.now = options.now ?? (() => new Date());
  }

  supports(source: SignalSourceId): boolean {
    return SEARXNG_FIRECRAWL_SIGNAL_SOURCES.has(source);
  }

  async collect(
    target: SignalTarget,
    source: SignalSourceId,
    tag: CallTag,
    _onCost?: CostReport,
  ): Promise<SourceResult> {
    if (!this.supports(source)) {
      return {
        sourceId: source,
        items: [],
        costMicros: 0,
        error: `Unsupported source "${source}" for SearXNG + Firecrawl collector`,
      };
    }

    const now = this.now();
    const plans = buildSourceAttemptPlans(source, target);
    const queriesAttempted: string[] = [];
    const strategiesTried: string[] = [];
    const relevantHits: WebSearchHit[] = [];
    const seenUrls = new Set<string>();
    const rejectedHits: WebSearchHit[] = [];
    let lastError: string | undefined;
    let searxngGotAnyResponse = false;

    const runEngine = async (
      engine: WebSearchProvider,
      engineTag: string,
      enginePlans: SearchAttemptPlan[],
      useBreaker: boolean,
    ) => {
      for (const plan of enginePlans) {
        if (useBreaker && this.breaker.isOpen()) break;
        if (queriesAttempted.length >= MAX_SEARCH_ATTEMPTS) break;
        queriesAttempted.push(plan.query);
        strategiesTried.push(
          engineTag === "searxng" ? plan.strategy : `${engineTag}:${plan.strategy}`,
        );
        const context: AdapterContext = {
          operationId: randomUUID(),
          traceId: "",
          spaceId: tag.spaceId,
          userId: "",
          signal: AbortSignal.timeout(this.timeoutMs),
        };
        try {
          const attemptHits = await engine.search(
            { query: plan.query, maxResults: MAX_SIGNAL_SEARCH_HITS, signal: context.signal },
            context,
          );
          if (useBreaker && attemptHits.length > 0) searxngGotAnyResponse = true;
          for (const hit of attemptHits) {
            if (seenUrls.has(hit.url)) continue;
            seenUrls.add(hit.url);
            if (hitMatchesSourceAndEntity(hit, source, target, now)) {
              relevantHits.push(hit);
            } else {
              rejectedHits.push(hit);
            }
          }
          // Stop looping only once we actually have relevant, non-stale evidence!
          if (relevantHits.length > 0) break;
        } catch (error) {
          lastError = error instanceof Error ? error.message : `${engineTag} signal search failed`;
        }
      }
    };

    // Round 1-N on Engine #1 (SearXNG)
    if (!this.breaker.isOpen()) {
      await runEngine(this.search, "searxng", plans.slice(0, 3), true);
      if (searxngGotAnyResponse) this.breaker.recordSuccess();
      else if (relevantHits.length === 0 && rejectedHits.length === 0) this.breaker.recordEmpty();
    }

    // Fallback to Engine #2 (WebProvider) when Engine #1 returned 0 relevant hits or was paused.
    if (relevantHits.length === 0 && this.fallbackSearch) {
      await runEngine(this.fallbackSearch, "web_engine2", plans.slice(0, 2), false);
    }

    // Direct careers-page probe via Firecrawl for job signals when search found 0 relevant hits.
    const cleanDomain = target.domain
      ?.trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    if (
      relevantHits.length === 0 &&
      (source === "gupy-jobs" || source === "linkedin-jobs") &&
      cleanDomain?.includes(".")
    ) {
      for (const path of ["/carreiras", "/vagas"]) {
        const careersUrl = `https://${cleanDomain}${path}`;
        queriesAttempted.push(`direct:${careersUrl}`);
        strategiesTried.push("domain_careers_direct");
        try {
          const page = await this.extractor.extract(careersUrl, { mode: "lightweight-first" });
          if (
            page?.markdown &&
            /\b(vaga|vagas|carreira|carreiras|oportunidade|candidat|jobs?)\b/i.test(page.markdown)
          ) {
            relevantHits.push({
              url: careersUrl,
              title: page.title || `Carreiras — ${target.name}`,
              snippet: bestSnippetFromMarkdown(page.markdown, target, page.markdown.slice(0, 400)),
              engine: "direct-careers",
            });
            break;
          }
        } catch {
          // Ignore missing /carreiras or /vagas path cleanly
        }
      }
    }

    // When 0 relevant hits exist, return empty items (never leak irrelevant hits as valid signals!)
    // while still reporting queriesAttempted & strategiesTried for the audit log.
    if (relevantHits.length === 0) {
      const usefulFacts: string[] = [];
      if (rejectedHits.length > 0) {
        usefulFacts.push(
          `${rejectedHits.length} resultado(s) de busca foram descartados automaticamente por não tratarem da empresa ${target.name} ou estarem fora da janela de data.`,
        );
      }
      return {
        sourceId: source,
        items: [],
        costMicros: 0,
        queriesAttempted,
        strategiesTried,
        ...(usefulFacts.length > 0 ? { usefulFacts } : {}),
        ...(lastError && rejectedHits.length === 0 ? { error: lastError } : {}),
      };
    }

    // Extract clean Markdown from top relevant hits via Firecrawl/lightweight HTTP (bounded concurrency = 2).
    const toExtract = relevantHits.slice(0, this.maxExtractedPages);
    const extractedMap = new Map<string, { title?: string; markdown: string }>();
    for (let i = 0; i < toExtract.length; i += 2) {
      const batch = toExtract.slice(i, i + 2);
      const results = await Promise.allSettled(
        batch.map(async (hit) => ({
          url: hit.url,
          page: await this.extractor.extract(hit.url, { mode: "lightweight-first" }),
        })),
      );
      for (const settled of results) {
        if (settled.status === "fulfilled" && settled.value.page) {
          extractedMap.set(settled.value.url, {
            ...(settled.value.page.title ? { title: settled.value.page.title } : {}),
            markdown: settled.value.page.markdown,
          });
        }
      }
    }

    const seen = new Set<string>();
    const items: SignalEvidence[] = [];
    for (const hit of relevantHits) {
      const extracted = extractedMap.get(hit.url);
      const title = (extracted?.title || hit.title || hit.url).slice(0, 240);
      const dedupeKey = dedupeKeyOf(source, hit.url, title);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const snippet = extracted
        ? bestSnippetFromMarkdown(extracted.markdown, target, hit.snippet)
        : hit.snippet.slice(0, SIGNAL_SNIPPET_MAX);
      const publishedAt = extractPublishedDate(
        extracted ? `${hit.snippet}\n${extracted.markdown}` : `${hit.title}\n${hit.snippet}`,
        now,
      );

      items.push({
        sourceId: source,
        url: hit.url,
        title,
        snippet,
        publishedAt,
        dedupeKey,
        confidence: extracted ? 0.8 : 0.6,
      });
    }

    return {
      sourceId: source,
      items,
      costMicros: 0,
      queriesAttempted,
      strategiesTried,
    };
  }
}

/**
 * Instantiates the G31 Dual-Engine self-hosted signal collector when SearXNG is enabled via
 * `SEARXNG_URL` or `WEB_SEARCH_PROVIDER=searxng` (plus optional Engine #2 `fallbackWeb`).
 */
export function createSearxngFirecrawlSignalCollector(
  env: NodeJS.ProcessEnv = process.env,
  deps: {
    fetcher?: typeof fetch;
    extractor?: PageExtractor;
    fallbackSearch?: WebSearchProvider;
    fallbackWeb?: Pick<WebProvider, "search">;
  } = {},
): SearxngFirecrawlSignalCollector | undefined {
  const provider = env.WEB_SEARCH_PROVIDER?.trim().toLowerCase();
  const explicitUrl = env.SEARXNG_URL?.trim();
  if (provider === "off" || provider === "disabled") return undefined;
  if (provider !== "searxng" && !explicitUrl) return undefined;

  const baseUrl = explicitUrl || SEARXNG_DEFAULT_URL;
  const fallbackSearch =
    deps.fallbackSearch ??
    (deps.fallbackWeb ? webProviderAsSearchEngine(deps.fallbackWeb) : undefined);

  return new SearxngFirecrawlSignalCollector({
    search: new SearxngWebSearchProvider({
      baseUrl,
      ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
    }),
    fallbackSearch,
    extractor: deps.extractor ?? createFirecrawlExtractor(env),
  });
}
