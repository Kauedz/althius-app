import { createHash, randomUUID } from "node:crypto";
import type { AdapterContext, WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import { MAX_INVESTIGATION_PAGES_PER_SEARCH } from "@althius/contracts";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import type { CompanySearchVariant } from "./company-search-variants.js";
import { companySearchVariants } from "./company-search-variants.js";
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

/** Maximum SearXNG search hits considered for one signal check. */
const MAX_SIGNAL_SEARCH_HITS = 8;
/** Maximum candidate pages extracted via Firecrawl/HTTP per signal check (protects VPS RAM). */
const MAX_SIGNAL_EXTRACTED_PAGES = 3;
/** Maximum search strategies attempted before declaring empty (always tries at least 2 when available). */
const MAX_SEARCH_STRATEGIES = 3;
/** Timeout per SearXNG signal query. */
const SIGNAL_SEARCH_TIMEOUT_MS = 8_000;
/** Maximum snippet length kept per signal item. */
const SIGNAL_SNIPPET_MAX = 500;
/** Sources that SearXNG + Firecrawl self-hosted can collect natively at zero platform cost. */
export const SEARXNG_FIRECRAWL_SIGNAL_SOURCES: ReadonlySet<SignalSourceId> = new Set([
  "news",
  "web",
  "serp",
  "maps-reviews",
]);

function dedupeKeyOf(sourceId: SignalSourceId, url: string | null, title: string): string {
  const basis = url ? url.replace(/[?#].*$/, "").toLowerCase() : title.toLowerCase();
  return `${sourceId}:${createHash("sha256").update(basis).digest("hex").slice(0, 16)}`;
}

function formatVariantQuery(
  source: SignalSourceId,
  variant: CompanySearchVariant,
  target: SignalTarget,
): string {
  const company = variant.quoted ? `"${variant.term}"` : variant.term;
  const topic = target.topic?.trim() ? ` ${target.topic.trim()}` : "";
  const needsBrAnchor = variant.strategy !== "domain" && variant.strategy !== "cnpj";
  const brAnchor = needsBrAnchor ? " Brasil" : "";
  switch (source) {
    case "news":
      return `${company}${topic || " notícias"}${brAnchor}`.trim();
    case "maps-reviews":
      return `${company} avaliações google maps`.trim();
    case "serp":
      return `${company}${topic}${brAnchor}`.trim();
    default:
      return `${company}${topic}${brAnchor}`.trim();
  }
}

/** Builds a focused pt-BR SearXNG query for a company + signal source (primary variant). */
export function buildSignalSearchQuery(source: SignalSourceId, target: SignalTarget): string {
  const variants = companySearchVariants(target);
  const first = variants[0] ?? {
    strategy: "short_legal_name" as const,
    term: target.name.trim(),
    quoted: true,
  };
  return formatVariantQuery(source, first, target);
}

/** Extracts an ISO date string if present in extracted Markdown or snippet. */
function extractPublishedDate(text: string): string | null {
  const isoMatch = text.match(/\b(20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b/);
  if (isoMatch?.[1]) return isoMatch[1];
  const brMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/(20\d{2})\b/);
  if (brMatch?.[1] && brMatch[2] && brMatch[3]) {
    const day = brMatch[1].padStart(2, "0");
    const month = brMatch[2].padStart(2, "0");
    return `${brMatch[3]}-${month}-${day}`;
  }
  return null;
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

export type SearxngFirecrawlSignalCollectorOptions = {
  search: WebSearchProvider;
  extractor?: PageExtractor | undefined;
  breaker?: SearxngCircuitBreaker;
  timeoutMs?: number;
  maxExtractedPages?: number;
};

/**
 * G31 self-hosted signal collector: uses SearXNG to discover fresh URLs for a monitored company
 * (automatically trying multiple search strategies — trade name, stripped legal name, domain, CNPJ)
 * and Firecrawl self-hosted (with lightweight HTTP fallback and SSRF validation) to extract clean
 * Markdown evidence at zero platform API cost (`costMicros: 0`).
 */
export class SearxngFirecrawlSignalCollector implements SignalCollectorProvider {
  private readonly search: WebSearchProvider;
  private readonly extractor: PageExtractor;
  private readonly breaker: SearxngCircuitBreaker;
  private readonly timeoutMs: number;
  private readonly maxExtractedPages: number;

  constructor(options: SearxngFirecrawlSignalCollectorOptions) {
    this.search = options.search;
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

    if (this.breaker.isOpen()) {
      return {
        sourceId: source,
        items: [],
        costMicros: 0,
        error: "SearXNG temporarily paused after empty/captcha streak",
      };
    }

    const variants = companySearchVariants(target).slice(0, MAX_SEARCH_STRATEGIES);
    const queriesAttempted: string[] = [];
    const strategiesTried: string[] = [];
    let hits: WebSearchHit[] = [];
    let lastError: string | undefined;

    for (const variant of variants) {
      if (this.breaker.isOpen()) break;
      const query = formatVariantQuery(source, variant, target);
      queriesAttempted.push(query);
      strategiesTried.push(variant.strategy);
      const context: AdapterContext = {
        operationId: randomUUID(),
        traceId: "",
        spaceId: tag.spaceId,
        userId: "",
        signal: AbortSignal.timeout(this.timeoutMs),
      };
      try {
        const attemptHits = await this.search.search(
          { query, maxResults: MAX_SIGNAL_SEARCH_HITS, signal: context.signal },
          context,
        );
        if (attemptHits.length > 0) {
          hits = attemptHits;
          break;
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : "SearXNG signal search failed";
      }
    }

    if (hits.length === 0) {
      this.breaker.recordEmpty();
      return {
        sourceId: source,
        items: [],
        costMicros: 0,
        queriesAttempted,
        strategiesTried,
        ...(lastError ? { error: lastError } : {}),
      };
    }
    this.breaker.recordSuccess();

    // Extract clean Markdown from top hits via Firecrawl/lightweight HTTP (bounded concurrency = 2).
    const toExtract = hits.slice(0, this.maxExtractedPages);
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
    for (const hit of hits) {
      const extracted = extractedMap.get(hit.url);
      const title = (extracted?.title || hit.title || hit.url).slice(0, 240);
      const dedupeKey = dedupeKeyOf(source, hit.url, title);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const snippet = extracted
        ? bestSnippetFromMarkdown(extracted.markdown, target, hit.snippet)
        : hit.snippet.slice(0, SIGNAL_SNIPPET_MAX);
      const publishedAt = extractPublishedDate(
        extracted ? `${hit.snippet}\n${extracted.markdown}` : hit.snippet,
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
 * Instantiates the G31 SearXNG + Firecrawl signal collector when SearXNG is enabled via
 * `SEARXNG_URL` or `WEB_SEARCH_PROVIDER=searxng`.
 */
export function createSearxngFirecrawlSignalCollector(
  env: NodeJS.ProcessEnv = process.env,
  deps: {
    fetcher?: typeof fetch;
    extractor?: PageExtractor;
  } = {},
): SearxngFirecrawlSignalCollector | undefined {
  const provider = env.WEB_SEARCH_PROVIDER?.trim().toLowerCase();
  const explicitUrl = env.SEARXNG_URL?.trim();
  if (provider === "off" || provider === "disabled") return undefined;
  if (provider !== "searxng" && !explicitUrl) return undefined;

  const baseUrl = explicitUrl || SEARXNG_DEFAULT_URL;
  return new SearxngFirecrawlSignalCollector({
    search: new SearxngWebSearchProvider({
      baseUrl,
      ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
    }),
    extractor: deps.extractor ?? createFirecrawlExtractor(env),
  });
}
