// The web as the first look of a map search: SearXNG first, Tavily as reserve when configured, and
// Apify map as the final fallback. A company found on the web is only kept once the Federal
// Revenue's data confirms it (MapsFirstDiscovery checks), so a blog or a listing never becomes a lead.

import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AdapterContext, WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import { normalizeDomain } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { findCachedScrapeRun, saveScrapeRunCache } from "@althius/db";
import { getLogger } from "@althius/logging";
import { z } from "zod";
import { cnpjsIn } from "./discovery-cascade.js";
import type { FoundCompany } from "./discovery-provider.js";
import {
  extractBrazilianPhone,
  extractCompanyFactsFromPage,
  extractGoogleRating,
  type PageExtractor,
} from "./firecrawl-client.js";
import type { MapSource } from "./platform-maps-discovery.js";
import {
  SEARXNG_DEFAULT_URL,
  SEARXNG_MAX_RESULTS,
  SearxngWebSearchProvider,
} from "./searxng-web-search.js";
import {
  TAVILY_MAX_RESULTS,
  TavilyWebSearchProvider,
  WebSearchError,
} from "./tavily-web-search.js";

/** One city's web search may take this long; past it the fallback or map is asked. */
export const WEB_SEARCH_TIMEOUT_MS = 8_000;
/** Cached web search query lifetime: 24 hours. */
export const WEB_SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
/** Maximum cached queries held in process memory before evicting the oldest entry. */
const WEB_SEARCH_CACHE_MAX_ENTRIES = 500;
/** Maximum simultaneous web searches inside one discovery round. */
export const WEB_SEARCH_CONCURRENCY = 2;
/** Short pause between batches of live web searches to avoid rate limits. */
export const WEB_SEARCH_BATCH_DELAY_MS = 350;
/** Consecutive empty/captcha responses from SearXNG before pausing it. */
export const SEARXNG_EMPTY_STREAK_LIMIT = 3;
/** How long SearXNG stays paused after consecutive empty/captcha responses: 10 minutes. */
export const SEARXNG_COOLDOWN_MS = 10 * 60 * 1_000;
/** Default maximum number of web searches executed in one discovery run. */
export const WEB_SEARCH_DEFAULT_MAX_PER_RUN = 6;
/** Upper safety bound on `WEB_SEARCH_MAX_PER_RUN`. */
export const WEB_SEARCH_HARD_MAX_PER_RUN = 20;
/** Maximum candidate sites extracted via Firecrawl/HTTP per city search. */
export const WEB_EXTRACT_MAX_PAGES_PER_CITY = 8;
/** Maximum simultaneous page extractions per city search (protects VPS RAM). */
export const WEB_EXTRACT_CONCURRENCY = 2;

const WEB_SEARCH_CACHE_SIGNAL = "web_search";

/** Sites that list, review or talk about companies: a page there is never the company's own site. */
const NOT_A_COMPANY_SITE = [
  "apontador.com.br",
  "bing.com",
  "casadosdados.com.br",
  "catho.com.br",
  "cnpj.biz",
  "cnpj.info",
  "cnpja.com",
  "econodata.com.br",
  "empresascnpj.com",
  "facebook.com",
  "glassdoor.com",
  "glassdoor.com.br",
  "google.com",
  "google.com.br",
  "gov.br",
  "guiamais.com.br",
  "indeed.com",
  "infojobs.com.br",
  "instagram.com",
  "jusbrasil.com.br",
  "linkedin.com",
  "mercadolivre.com.br",
  "olx.com.br",
  "reclameaqui.com.br",
  "solutudo.com.br",
  "telelistas.net",
  "tiktok.com",
  "tripadvisor.com",
  "tripadvisor.com.br",
  "twitter.com",
  "wikipedia.org",
  "x.com",
  "yelp.com",
  "youtube.com",
];

/** Titles of pages about many companies at once: rankings, lists and guides. */
const LISTING_TITLE =
  /\b(melhores|top\s*\d+|\d+\s+(empresas|maiores)|maiores|ranking|lista de|guia de|onde encontrar)\b/i;

/** Words a site puts before or after its name that say nothing about the company. */
const SITE_WORDS = /^(home|in[ií]cio|p[aá]gina inicial|site oficial|bem[- ]vindo[s]?( (a|ao))?)$/i;

const cachedHitSchema = z.object({
  url: z.string(),
  title: z.string(),
  snippet: z.string(),
  engine: z.string().optional(),
});
const cachedHitsSchema = z.array(cachedHitSchema);

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

function normalizeQueryKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

function queryHashOf(normalizedQuery: string): string {
  return createHash("sha256").update(normalizedQuery).digest("hex").slice(0, 32);
}

function isCompanySite(domain: string): boolean {
  return !NOT_A_COMPANY_SITE.some((site) => domain === site || domain.endsWith(`.${site}`));
}

/** The company's name in a page title: the part that matches its site, or the first part that is not a site word. */
export function nameOfTitle(title: string, domain: string): string | undefined {
  const parts = title
    .split(/\s+[|\-–—:·•]\s+/)
    .map((part) => part.trim())
    .filter((part) => part && !SITE_WORDS.test(part));
  const label = fold(domain.split(".")[0] ?? "");
  const matching = parts.find((part) => {
    const key = fold(part);
    return key.length >= 3 && label.length >= 3 && (label.includes(key) || key.includes(label));
  });
  const name = matching ?? parts[0];
  return name && name.length >= 2 && name.length <= 80 ? name : undefined;
}

/** The companies a city's web results stand for: one per site, own sites only, never a listing page. */
export function companiesOfWebHits(
  hits: WebSearchHit[],
  city: { name: string; state: string },
): FoundCompany[] {
  const seen = new Set<string>();
  const companies: FoundCompany[] = [];
  for (const hit of hits) {
    const domain = normalizeDomain(hit.url);
    if (!domain || !isCompanySite(domain) || seen.has(domain)) continue;
    if (LISTING_TITLE.test(hit.title)) continue;
    const name = nameOfTitle(hit.title, domain);
    if (!name) continue;
    seen.add(domain);
    const snippetText = `${hit.title}\n${hit.snippet}`;
    const snippetCnpj = cnpjsIn(snippetText)[0];
    const snippetPhone = extractBrazilianPhone(snippetText);
    const { rating: snippetRating, reviews: snippetReviews } = extractGoogleRating(snippetText);
    const profile = {
      ...(snippetPhone ? { phone: snippetPhone } : {}),
      ...(snippetRating !== undefined ? { rating: snippetRating } : {}),
      ...(snippetReviews !== undefined ? { reviews: snippetReviews } : {}),
    };
    companies.push({
      name,
      domain,
      ...(snippetCnpj ? { cnpj: snippetCnpj } : {}),
      ...(hit.snippet ? { description: hit.snippet.slice(0, 500) } : {}),
      city: city.name,
      state: city.state,
      country: "BR",
      location: { city: city.name, state: city.state },
      ...(Object.keys(profile).length > 0 ? { profile } : {}),
    });
  }
  return companies;
}

export type CachedWebSearchEntry = {
  provider: string;
  hits: WebSearchHit[];
};

export interface WebSearchCache {
  get(query: string): Promise<CachedWebSearchEntry | undefined>;
  set(query: string, provider: string, hits: WebSearchHit[]): Promise<void>;
}

type ScrapeCacheDb = Partial<Pick<PrismaClient, "discoveryScrapeRun">>;

/**
 * 24-hour web search cache backed by in-process memory and, when available, Postgres
 * `discovery_scrape_runs` so API and worker instances reuse recent results without re-querying.
 */
export function createWebSearchCache(
  options: {
    prisma?: ScrapeCacheDb | undefined;
    ttlMs?: number;
    maxEntries?: number;
    now?: () => number;
  } = {},
): WebSearchCache {
  const ttlMs = options.ttlMs ?? WEB_SEARCH_CACHE_TTL_MS;
  const maxEntries = options.maxEntries ?? WEB_SEARCH_CACHE_MAX_ENTRIES;
  const now = options.now ?? Date.now;
  const memory = new Map<string, CachedWebSearchEntry & { expiresAt: number }>();

  const remember = (key: string, entry: CachedWebSearchEntry, expiresAt: number) => {
    if (memory.has(key)) memory.delete(key);
    while (memory.size >= maxEntries) {
      const oldest = memory.keys().next().value;
      if (oldest === undefined) break;
      memory.delete(oldest);
    }
    memory.set(key, { ...entry, expiresAt });
  };

  return {
    async get(query) {
      const key = normalizeQueryKey(query);
      if (!key) return undefined;
      const currentMs = now();
      const local = memory.get(key);
      if (local) {
        if (local.expiresAt > currentMs) {
          return { provider: local.provider, hits: local.hits };
        }
        memory.delete(key);
      }
      const table = options.prisma?.discoveryScrapeRun;
      if (!table) return undefined;
      const row = await findCachedScrapeRun(
        { discoveryScrapeRun: table },
        WEB_SEARCH_CACHE_SIGNAL,
        queryHashOf(key),
        new Date(currentMs),
      ).catch(() => null);
      if (!row) return undefined;
      const parsed = cachedHitsSchema.safeParse(row.itemsJson);
      if (!parsed.success || parsed.data.length === 0) return undefined;
      const entry: CachedWebSearchEntry = { provider: row.actorId, hits: parsed.data };
      remember(key, entry, row.expiresAt.getTime());
      return entry;
    },

    async set(query, provider, hits) {
      if (hits.length === 0) return;
      const key = normalizeQueryKey(query);
      if (!key) return;
      const currentMs = now();
      remember(key, { provider, hits }, currentMs + ttlMs);
      const table = options.prisma?.discoveryScrapeRun;
      if (!table) return;
      await saveScrapeRunCache(
        { discoveryScrapeRun: table },
        {
          signal: WEB_SEARCH_CACHE_SIGNAL,
          actorId: provider,
          queryHash: queryHashOf(key),
          queryText: key.slice(0, 500),
          itemsJson: hits as unknown as Parameters<typeof saveScrapeRunCache>[1]["itemsJson"],
          itemCount: hits.length,
          costMicros: 0,
          ttlHours: Math.max(1, Math.round(ttlMs / 3_600_000)),
          now: new Date(currentMs),
        },
      ).catch(() => undefined);
    },
  };
}

/**
 * Temporarily pauses SearXNG after consecutive empty (or captcha) responses so discovery switches
 * straight to its configured fallback during the cooldown window.
 */
export class SearxngCircuitBreaker {
  private consecutiveEmpty = 0;
  private openUntil = 0;
  private readonly emptyThreshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;

  constructor(options: { emptyThreshold?: number; cooldownMs?: number; now?: () => number } = {}) {
    this.emptyThreshold = Math.max(1, options.emptyThreshold ?? SEARXNG_EMPTY_STREAK_LIMIT);
    this.cooldownMs = Math.max(1, options.cooldownMs ?? SEARXNG_COOLDOWN_MS);
    this.now = options.now ?? Date.now;
  }

  isOpen(): boolean {
    return this.now() < this.openUntil;
  }

  remainingMs(): number {
    return Math.max(0, this.openUntil - this.now());
  }

  recordSuccess(): void {
    this.consecutiveEmpty = 0;
    this.openUntil = 0;
  }

  /** Records an empty or captcha response; returns true when this call trips the breaker open. */
  recordEmpty(): boolean {
    this.consecutiveEmpty += 1;
    if (this.consecutiveEmpty >= this.emptyThreshold) {
      this.openUntil = this.now() + this.cooldownMs;
      this.consecutiveEmpty = 0;
      return true;
    }
    return false;
  }
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      error.name === "AbortError" ||
      /timed?\s*out|aborted/i.test(error.message))
  );
}

function isCaptchaError(error: unknown): boolean {
  return error instanceof WebSearchError && error.code === "captcha";
}

function errorOutcome(error: unknown): "timeout" | "captcha" | "error" {
  if (isTimeoutError(error)) return "timeout";
  if (isCaptchaError(error)) return "captcha";
  return "error";
}

/** Parses `WEB_SEARCH_MAX_PER_RUN` into a bounded non-negative integer. */
export function resolveWebSearchMaxPerRun(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.WEB_SEARCH_MAX_PER_RUN?.trim();
  if (!raw) return WEB_SEARCH_DEFAULT_MAX_PER_RUN;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return WEB_SEARCH_DEFAULT_MAX_PER_RUN;
  return Math.min(WEB_SEARCH_HARD_MAX_PER_RUN, Math.floor(parsed));
}

export type DiscoveryWebSearchConfig = {
  primary: WebSearchProvider;
  fallback?: WebSearchProvider;
  maxPerRun: number;
};

/**
 * Resolves the discovery web search chain from environment variables:
 * - `WEB_SEARCH_PROVIDER`: `searxng` | `tavily` | `off` (or `disabled`, default off)
 * - `WEB_SEARCH_FALLBACK`: `tavily` | `off` (default `tavily` when primary is `searxng` and `WEB_SEARCH_API_KEY` is set)
 * - `SEARXNG_URL`: internal SearXNG base URL (default `http://searxng:8080`)
 * - `WEB_SEARCH_API_KEY`: API key for Tavily (as primary or fallback)
 * - `WEB_SEARCH_MAX_PER_RUN`: cap on web searches executed per discovery run
 */
export function createDiscoveryWebSearch(
  env: NodeJS.ProcessEnv = process.env,
  fetcher?: typeof fetch,
): DiscoveryWebSearchConfig | undefined {
  const rawKind = env.WEB_SEARCH_PROVIDER?.trim().toLowerCase();
  const kind = rawKind || (env.SEARXNG_URL?.trim() ? "searxng" : undefined);
  if (!kind || kind === "off" || kind === "disabled") return undefined;

  const maxPerRun = resolveWebSearchMaxPerRun(env);
  const apiKey = env.WEB_SEARCH_API_KEY?.trim();

  if (kind === "tavily") {
    if (!apiKey) return undefined;
    return {
      primary: new TavilyWebSearchProvider({ apiKey, ...(fetcher ? { fetcher } : {}) }),
      maxPerRun,
    };
  }

  if (kind === "searxng") {
    const baseUrl = env.SEARXNG_URL?.trim() || SEARXNG_DEFAULT_URL;
    const primary = new SearxngWebSearchProvider({ baseUrl, ...(fetcher ? { fetcher } : {}) });
    const fallbackKind = env.WEB_SEARCH_FALLBACK?.trim().toLowerCase();
    let fallback: WebSearchProvider | undefined;
    if (!fallbackKind || fallbackKind === "tavily") {
      if (apiKey) {
        fallback = new TavilyWebSearchProvider({ apiKey, ...(fetcher ? { fetcher } : {}) });
      }
    } else if (fallbackKind !== "off" && fallbackKind !== "disabled") {
      throw new Error(`Unknown web search fallback "${fallbackKind}"`);
    }
    return { primary, ...(fallback ? { fallback } : {}), maxPerRun };
  }

  throw new Error(`Unknown web search provider "${kind}"`);
}

export type WebCompanySourceOptions = {
  search: WebSearchProvider;
  fallback?: WebSearchProvider | undefined;
  /** Optional Firecrawl/HTTP page extractor for Stage 1 enrichment (CNPJ, phone, rating, signals). */
  extractor?: PageExtractor | undefined;
  /** Maximum pages extracted per city batch via Firecrawl/HTTP. */
  maxExtractPerCity?: number;
  timeoutMs?: number;
  maxPerRun?: number;
  concurrency?: number;
  batchDelayMs?: number;
  cache?: WebSearchCache | false;
  breaker?: SearxngCircuitBreaker;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

async function runSingleProvider(
  provider: WebSearchProvider,
  query: string,
  maxResults: number,
  timeoutMs: number,
  now: () => number,
): Promise<{ hits: WebSearchHit[]; durationMs: number }> {
  const startedAt = now();
  const signal = AbortSignal.timeout(timeoutMs);
  const context: AdapterContext = {
    operationId: randomUUID(),
    traceId: "",
    spaceId: "",
    userId: "",
    signal,
  };
  const hits = await provider.search({ query, maxResults, signal }, context);
  return { hits, durationMs: Math.max(0, now() - startedAt) };
}

/**
 * The web as a map source: searches each city in small bounded batches with a 24-hour query cache,
 * short pauses between batches, a temporary circuit breaker for SearXNG, and automatic fallback
 * from SearXNG to Tavily (and ultimately to Apify in `MapsFirstDiscovery`).
 */
export function webCompanySource(options: WebCompanySourceOptions): MapSource {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => delay(ms));
  const timeoutMs = options.timeoutMs ?? WEB_SEARCH_TIMEOUT_MS;
  const maxPerRun = Math.max(0, Math.floor(options.maxPerRun ?? WEB_SEARCH_DEFAULT_MAX_PER_RUN));
  const concurrency = Math.min(
    3,
    Math.max(1, Math.floor(options.concurrency ?? WEB_SEARCH_CONCURRENCY)),
  );
  const batchDelayMs = Math.max(0, options.batchDelayMs ?? WEB_SEARCH_BATCH_DELAY_MS);
  const cache =
    options.cache === false ? undefined : (options.cache ?? createWebSearchCache({ now }));
  const breaker = options.breaker ?? new SearxngCircuitBreaker({ now });
  const extractor = options.extractor;
  const maxExtractPerCity = Math.max(
    0,
    Math.floor(options.maxExtractPerCity ?? WEB_EXTRACT_MAX_PAGES_PER_CITY),
  );
  const primaryId = options.search.describe().id;
  const fallbackId = options.fallback?.describe().id;
  const maxProviderResults = Math.max(TAVILY_MAX_RESULTS, SEARXNG_MAX_RESULTS);

  const searchCity = async (
    queryText: string,
    limit: number,
  ): Promise<{ hits: WebSearchHit[]; live: boolean }> => {
    const logger = getLogger();
    const maxResults = Math.min(maxProviderResults, Math.max(5, limit));

    if (cache) {
      const cacheStarted = now();
      const cached = await cache.get(queryText);
      if (cached) {
        logger.info("discovery web search", {
          provider: cached.provider,
          results: cached.hits.length,
          durationMs: Math.max(0, now() - cacheStarted),
          cached: true,
          outcome: "cache_hit",
        });
        return { hits: cached.hits, live: false };
      }
    }

    let primaryError: unknown;
    const isSearxng = primaryId === "searxng";
    const skipPrimary = isSearxng && breaker.isOpen();

    if (skipPrimary) {
      logger.info("discovery web search", {
        provider: primaryId,
        results: 0,
        durationMs: 0,
        cached: false,
        outcome: "skipped_breaker",
        cooldownRemainingMs: breaker.remainingMs(),
      });
    } else {
      const startedAt = now();
      try {
        const { hits, durationMs } = await runSingleProvider(
          options.search,
          queryText,
          maxResults,
          timeoutMs,
          now,
        );
        if (hits.length > 0) {
          if (isSearxng) breaker.recordSuccess();
          logger.info("discovery web search", {
            provider: primaryId,
            results: hits.length,
            durationMs,
            cached: false,
            outcome: "ok",
          });
          await cache?.set(queryText, primaryId, hits);
          return { hits, live: true };
        }
        logger.info("discovery web search", {
          provider: primaryId,
          results: 0,
          durationMs,
          cached: false,
          outcome: "empty",
        });
        if (isSearxng && breaker.recordEmpty()) {
          logger.warn("searxng circuit breaker opened", {
            reason: "empty",
            cooldownMs: breaker.remainingMs(),
          });
        }
      } catch (error) {
        primaryError = error;
        const durationMs = Math.max(0, now() - startedAt);
        const outcome = errorOutcome(error);
        logger.warn("discovery web search failed", {
          provider: primaryId,
          results: 0,
          durationMs,
          cached: false,
          outcome,
          ...(error instanceof WebSearchError && error.status !== undefined
            ? { status: error.status }
            : {}),
          error: error instanceof Error ? error.name : "unknown",
        });
        if (isSearxng && outcome === "captcha" && breaker.recordEmpty()) {
          logger.warn("searxng circuit breaker opened", {
            reason: "captcha",
            cooldownMs: breaker.remainingMs(),
          });
        }
      }
    }

    if (options.fallback && fallbackId) {
      const startedAt = now();
      try {
        const { hits, durationMs } = await runSingleProvider(
          options.fallback,
          queryText,
          maxResults,
          timeoutMs,
          now,
        );
        logger.info("discovery web search", {
          provider: fallbackId,
          results: hits.length,
          durationMs,
          cached: false,
          outcome: hits.length > 0 ? "ok" : "empty",
          fallbackFrom: primaryId,
        });
        if (hits.length > 0) {
          await cache?.set(queryText, fallbackId, hits);
        }
        return { hits, live: true };
      } catch (error) {
        const durationMs = Math.max(0, now() - startedAt);
        const outcome = errorOutcome(error);
        logger.warn("discovery web search failed", {
          provider: fallbackId,
          results: 0,
          durationMs,
          cached: false,
          outcome,
          fallbackFrom: primaryId,
          ...(error instanceof WebSearchError && error.status !== undefined
            ? { status: error.status }
            : {}),
          error: error instanceof Error ? error.name : "unknown",
        });
        throw error;
      }
    }

    if (primaryError !== undefined) throw primaryError;
    return { hits: [], live: !skipPrimary };
  };

  return async ({ query, places, limit }) => {
    const selectedPlaces = places.slice(0, maxPerRun);
    if (selectedPlaces.length === 0) return [];

    const allResults: PromiseSettledResult<{ companies: FoundCompany[]; live: boolean }>[] = [];
    for (let offset = 0; offset < selectedPlaces.length; offset += concurrency) {
      const batch = selectedPlaces.slice(offset, offset + concurrency);
      const batchResults = await Promise.allSettled(
        batch.map(async (city) => {
          const queryText = `${query} em ${city.name} ${city.state}`;
          const { hits, live } = await searchCity(queryText, limit);
          const companies = companiesOfWebHits(hits, city);
          if (!extractor || companies.length === 0 || maxExtractPerCity === 0) {
            return { companies, live };
          }
          const urlByDomain = new Map<string, string>();
          for (const hit of hits) {
            const domain = normalizeDomain(hit.url);
            if (domain && !urlByDomain.has(domain)) urlByDomain.set(domain, hit.url);
          }
          const enriched = await enrichWebCompaniesWithExtractor(
            companies,
            urlByDomain,
            extractor,
            maxExtractPerCity,
          );
          return { companies: enriched, live };
        }),
      );
      allResults.push(...batchResults);

      const hasMoreBatches = offset + concurrency < selectedPlaces.length;
      const didLiveCall = batchResults.some(
        (result) => result.status === "rejected" || result.value.live,
      );
      if (hasMoreBatches && didLiveCall && batchDelayMs > 0) {
        await sleep(batchDelayMs);
      }
    }

    const found = allResults.flatMap((result) =>
      result.status === "fulfilled" ? result.value.companies : [],
    );
    const failed = allResults.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (
      failed &&
      found.length === 0 &&
      allResults.every((result) => result.status === "rejected")
    ) {
      throw failed.reason;
    }
    return found;
  };
}

/**
 * Stage 1 Firecrawl/HTTP extraction for candidate web companies: extracts CNPJ, phone/WhatsApp,
 * Google rating, and clean description from each company's own website before Stage 2 local
 * Receita DB confirmation. Concurrency is bounded to protect self-hosted VPS RAM.
 */
export async function enrichWebCompaniesWithExtractor(
  companies: FoundCompany[],
  urlByDomain: ReadonlyMap<string, string>,
  extractor: PageExtractor,
  maxPages = WEB_EXTRACT_MAX_PAGES_PER_CITY,
): Promise<FoundCompany[]> {
  const result = [...companies];
  const targets = result
    .map((company, index) => ({
      company,
      index,
      url: company.domain ? urlByDomain.get(company.domain) : undefined,
    }))
    .filter((entry): entry is { company: FoundCompany; index: number; url: string } =>
      Boolean(entry.url),
    )
    .slice(0, maxPages);

  for (let offset = 0; offset < targets.length; offset += WEB_EXTRACT_CONCURRENCY) {
    const batch = targets.slice(offset, offset + WEB_EXTRACT_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async ({ company, index, url }) => {
        const page = await extractor.extract(url);
        if (!page) return { index, company };
        const facts = extractCompanyFactsFromPage(page);
        const mergedProfile = {
          ...(company.profile ?? {}),
          ...(facts.phone && !company.profile?.phone ? { phone: facts.phone } : {}),
          ...(facts.rating !== undefined && company.profile?.rating === undefined
            ? { rating: facts.rating }
            : {}),
          ...(facts.reviews !== undefined && company.profile?.reviews === undefined
            ? { reviews: facts.reviews }
            : {}),
        };
        return {
          index,
          company: {
            ...company,
            ...(facts.cnpjs[0] && !company.cnpj ? { cnpj: facts.cnpjs[0] } : {}),
            ...(facts.summary && !company.description ? { description: facts.summary } : {}),
            ...(Object.keys(mergedProfile).length > 0 ? { profile: mergedProfile } : {}),
          },
        };
      }),
    );
    for (const item of settled) {
      if (item.status === "fulfilled") {
        result[item.value.index] = item.value.company;
      }
    }
  }
  return result;
}
