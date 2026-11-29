import { cnpjsIn } from "./discovery-cascade.js";
import { mergeJobPostingFacts } from "./job-posting-extract.js";
import { assertSafeWebUrl, fetchSafeWebText, type ResolveHostname } from "./web-ssrf.js";

/** Default internal Docker address for self-hosted Firecrawl (`POST /v1/scrape`). */
export const FIRECRAWL_DEFAULT_TIMEOUT_MS = 12_000;
/** Lightweight HTTP fetch timeout before deciding whether to escalate to Firecrawl. */
export const LIGHTWEIGHT_FETCH_TIMEOUT_MS = 6_000;
/** Maximum HTML bytes fetched by the lightweight extractor. */
const LIGHTWEIGHT_MAX_BYTES = 512 * 1024;
/** Minimum extracted text length before lightweight HTML is treated as a JS-only shell. */
const MIN_LIGHTWEIGHT_TEXT_CHARS = 240;
/** Maximum Markdown/text kept per page so extraction stays compact for discovery and signals. */
const MAX_EXTRACTED_CHARS = 16_000;

export type PageExtractionMode = "lightweight-first" | "firecrawl-first";

export type ExtractedPage = {
  url: string;
  title?: string;
  markdown: string;
  source: "firecrawl" | "http";
};

export type ExtractedCompanyFacts = {
  cnpjs: string[];
  phone?: string;
  rating?: number;
  reviews?: number;
  summary?: string;
  source: "firecrawl" | "http";
};

export interface PageExtractor {
  extract(
    url: string,
    options?: {
      mode?: PageExtractionMode;
      signal?: AbortSignal;
      /** Milliseconds to wait for JS-rendered content (Firecrawl `waitFor`). */
      waitFor?: number;
      actions?: unknown[];
    },
  ): Promise<ExtractedPage | null>;
}

/** Validates and normalizes a self-hosted Firecrawl base URL. */
export function parseFirecrawlBaseUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid FIRECRAWL_BASE_URL "${trimmed}"`);
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`Invalid FIRECRAWL_BASE_URL "${trimmed}"`);
  }
  return parsed.href.replace(/\/+$/, "");
}

/** Strips HTML scripts/styles/tags into compact plain text for lightweight fallback extraction. */
export function htmlToPlainText(html: string): { title?: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim()
    : undefined;
  const cleaned = html
    .replace(/<title[\s\S]*?<\/title>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const text = decodeHtmlEntities(cleaned)
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
  return { ...(title ? { title } : {}), text };
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/** Detects SPA shells (Next/React/Vite empty root) where Firecrawl rendering adds real value. */

function extractableJobHtml(html: string): boolean {
  return /application\/ld\+json|JobPosting|publishedDate|datePosted/i.test(html);
}

export function looksJsHeavyHtml(html: string, extractedText: string): boolean {
  if (extractedText.length < MIN_LIGHTWEIGHT_TEXT_CHARS) return true;
  if (/__NEXT_DATA__|window\.__NUXT__|id=["'](?:root|app)["']>\s*<\/div>/i.test(html)) {
    return extractedText.length < 600;
  }
  return false;
}

/** Extracts the first plausible Brazilian phone / WhatsApp number from Markdown or page text. */
export function extractBrazilianPhone(text: string): string | undefined {
  // WhatsApp direct link: wa.me/5511999998888 or api.whatsapp.com/send?phone=5511...
  const waMatch = text.match(/(?:wa\.me\/|phone=)(?:55)?(\d{10,11})\b/i);
  if (waMatch?.[1]) return waMatch[1];

  // tel:+5511999998888 or tel:(11) 99999-8888
  const telMatch = text.match(/tel:\s*(?:\+?55)?[\s().-]*(\d{2})[\s().-]*(\d{4,5})[\s.-]*(\d{4})/i);
  if (telMatch?.[1] && telMatch[2] && telMatch[3]) {
    return `${telMatch[1]}${telMatch[2]}${telMatch[3]}`;
  }

  // Formatted Brazilian phone: (11) 99999-8888, +55 11 3333-4444, 11 98888-7777
  const formatted = text.match(
    /(?:\+?55[\s.-]*)?\(?\s*([1-9]\d)\s*\)?[\s.-]*(9?\d{4})[\s.-](\d{4})\b/,
  );
  if (formatted?.[1] && formatted[2] && formatted[3]) {
    return `${formatted[1]}${formatted[2]}${formatted[3]}`;
  }

  return undefined;
}

/** Extracts a Google / review rating (0–5) and review count when present in snippet or page text. */
export function extractGoogleRating(text: string): { rating?: number; reviews?: number } {
  let rating: number | undefined;
  let reviews: number | undefined;

  const ratingPatterns = [
    /(?:nota|avalia[çc][ãa]o|google(?:\s+maps)?|rating)\s*[:\-–]?\s*([1-5][.,]\d)\s*(?:\/\s*5|estrelas?|stars?)?/i,
    /\b([1-5][.,]\d)\s*(?:de\s*5|\/\s*5|\s*estrelas?|\s*stars?)/i,
  ];
  for (const pattern of ratingPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const value = Number(match[1].replace(",", "."));
      if (Number.isFinite(value) && value >= 1 && value <= 5) {
        rating = Math.round(value * 10) / 10;
        break;
      }
    }
  }

  const reviewMatch = text.match(
    /\b(\d{1,5})\s*(?:avalia[çc][õo]es|reviews?|coment[áa]rios\s+no\s+google)\b/i,
  );
  if (reviewMatch?.[1]) {
    const count = Number(reviewMatch[1]);
    if (Number.isFinite(count) && count >= 0) reviews = count;
  }

  return {
    ...(rating !== undefined ? { rating } : {}),
    ...(reviews !== undefined ? { reviews } : {}),
  };
}

/** Extracts Brazilian company facts (CNPJ, phone, Google rating, summary) from extracted Markdown/text. */
export function extractCompanyFactsFromPage(page: ExtractedPage): ExtractedCompanyFacts {
  const combined = `${page.title ?? ""}\n${page.markdown}`;
  const cnpjs = cnpjsIn(combined);
  const phone = extractBrazilianPhone(combined);
  const { rating, reviews } = extractGoogleRating(combined);
  const summaryLine = page.markdown
    .split("\n")
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .find((line) => line.length >= 30);

  return {
    cnpjs,
    ...(phone ? { phone } : {}),
    ...(rating !== undefined ? { rating } : {}),
    ...(reviews !== undefined ? { reviews } : {}),
    ...(summaryLine ? { summary: summaryLine.slice(0, 400) } : {}),
    source: page.source,
  };
}

export type FirecrawlClientOptions = {
  /** Base URL of self-hosted Firecrawl (e.g. `http://firecrawl:3002`). Optional: falls back to safe HTTP when absent. */
  baseUrl?: string | undefined;
  /** Optional API key if the Firecrawl instance enforces Bearer auth. */
  apiKey?: string | undefined;
  /** Timeout for Firecrawl `/v1/scrape` requests. */
  timeoutMs?: number;
  /** Timeout for lightweight SSRF-safe HTTP fetch. */
  lightweightTimeoutMs?: number;
  /** Default extraction mode (`lightweight-first` conserves VPS RAM; `firecrawl-first` always prefers Firecrawl). */
  defaultMode?: PageExtractionMode;
  /** Fetch implementation for Firecrawl API calls (test seam). */
  firecrawlFetcher?: typeof fetch;
  /** Fetch implementation for lightweight target-page HTTP fetches (test seam). */
  httpFetcher?: typeof fetch;
  /** DNS resolver seam for SSRF validation in tests. */
  resolveHostname?: ResolveHostname;
};

/**
 * Self-hosted Firecrawl (`/v1/scrape`) client with SSRF protection (`assertSafeWebUrl`) and
 * lightweight HTTP fallback. Supports `lightweight-first` (saves Contabo VPS RAM by only escalating
 * JS-heavy or empty pages to Firecrawl) and `firecrawl-first`.
 */
export class FirecrawlClient implements PageExtractor {
  private readonly baseUrl: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly lightweightTimeoutMs: number;
  private readonly defaultMode: PageExtractionMode;
  private readonly firecrawlFetcher: typeof fetch;
  private readonly httpFetcher: typeof fetch | undefined;
  private readonly resolveHostname: ResolveHostname | undefined;

  constructor(options: FirecrawlClientOptions = {}) {
    this.baseUrl = parseFirecrawlBaseUrl(options.baseUrl);
    this.apiKey = options.apiKey?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? FIRECRAWL_DEFAULT_TIMEOUT_MS;
    this.lightweightTimeoutMs = options.lightweightTimeoutMs ?? LIGHTWEIGHT_FETCH_TIMEOUT_MS;
    this.defaultMode = options.defaultMode ?? "lightweight-first";
    this.firecrawlFetcher = options.firecrawlFetcher ?? fetch;
    this.httpFetcher = options.httpFetcher;
    this.resolveHostname = options.resolveHostname;
  }

  hasFirecrawl(): boolean {
    return Boolean(this.baseUrl);
  }

  async extract(
    targetUrl: string,
    options: {
      mode?: PageExtractionMode;
      signal?: AbortSignal;
      waitFor?: number;
      actions?: unknown[];
    } = {},
  ): Promise<ExtractedPage | null> {
    // Always enforce SSRF protection before passing any URL to Firecrawl or HTTP fetch.
    let validated: URL;
    try {
      validated = await assertSafeWebUrl(
        targetUrl,
        this.resolveHostname,
        options.signal,
        [80, 443],
      );
    } catch {
      return null;
    }

    const mode = options.mode ?? this.defaultMode;
    if (mode === "firecrawl-first" && this.baseUrl) {
      const crawled = await this.scrapeViaFirecrawl(validated.href, options.signal, options);
      if (crawled) return crawled;
      return this.fetchLightweight(validated.href, options.signal);
    }

    const light = await this.fetchLightweightWithRaw(validated.href, options.signal);
    if (light && !looksJsHeavyHtml(light.rawHtml, light.page.markdown)) {
      return light.page;
    }

    if (this.baseUrl) {
      const crawled = await this.scrapeViaFirecrawl(validated.href, options.signal, options);
      if (crawled) return crawled;
    }

    return light?.page ?? null;
  }

  private async scrapeViaFirecrawl(
    url: string,
    parentSignal?: AbortSignal,
    extras?: { waitFor?: number; actions?: unknown[] },
  ): Promise<ExtractedPage | null> {
    if (!this.baseUrl) return null;
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;

    try {
      const response = await this.firecrawlFetcher(`${this.baseUrl}/v1/scrape`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          url,
          formats: ["markdown", "rawHtml"],
          onlyMainContent: true,
          ...(typeof extras?.waitFor === "number" && extras.waitFor > 0 ? { waitFor: extras.waitFor } : {}),
          ...(extras?.actions && extras.actions.length > 0 ? { actions: extras.actions } : {}),
        }),
        signal,
      });
      if (!response.ok) return null;
      const body = (await response.json()) as {
        success?: boolean;
        data?: {
          markdown?: unknown;
          rawHtml?: unknown;
          html?: unknown;
          metadata?: { title?: unknown; sourceURL?: unknown } | null;
        } | null;
      };
      if (body.success === false) return null;
      const sourceURL = body.data?.metadata?.sourceURL;
      const finalUrlValue =
        typeof sourceURL === "string" && sourceURL.trim() ? sourceURL.trim() : url;
      let finalUrl: URL;
      try {
        finalUrl = await assertSafeWebUrl(
          finalUrlValue,
          this.resolveHostname,
          parentSignal,
          [80, 443],
        );
        if (finalUrl.host !== new URL(url).host) return null;
      } catch {
        return null;
      }
      const rawMarkdown =
        typeof body.data?.markdown === "string"
          ? body.data.markdown.trim()
          : "";
      const rawHtml =
        (typeof body.data?.rawHtml === "string" && body.data.rawHtml) ||
        (typeof body.data?.html === "string" && body.data.html) ||
        "";
      const markdown = mergeJobPostingFacts(rawMarkdown, rawHtml || rawMarkdown).slice(
        0,
        MAX_EXTRACTED_CHARS,
      );
      if (!markdown) return null;
      const title =
        typeof body.data?.metadata?.title === "string" && body.data.metadata.title.trim()
          ? body.data.metadata.title.trim()
          : undefined;
      return {
        url: finalUrl.href,
        ...(title ? { title } : {}),
        markdown,
        source: "firecrawl",
      };
    } catch {
      return null;
    }
  }

  private async fetchLightweight(
    url: string,
    parentSignal?: AbortSignal,
  ): Promise<ExtractedPage | null> {
    const result = await this.fetchLightweightWithRaw(url, parentSignal);
    return result?.page ?? null;
  }

  private async fetchLightweightWithRaw(
    url: string,
    parentSignal?: AbortSignal,
  ): Promise<{ rawHtml: string; page: ExtractedPage } | null> {
    try {
      const response = await fetchSafeWebText(url, {
        ...(this.httpFetcher ? { fetch: this.httpFetcher } : {}),
        ...(this.resolveHostname ? { resolveHostname: this.resolveHostname } : {}),
        timeoutMs: this.lightweightTimeoutMs,
        maxBytes: LIGHTWEIGHT_MAX_BYTES,
        truncate: true,
        allowedPorts: [80, 443],
        ...(parentSignal ? { signal: parentSignal } : {}),
      });
      if (!response.body.trim()) return null;
      const contentType = (response.contentType ?? "").toLowerCase();
      if (
        contentType &&
        !contentType.includes("text/html") &&
        !contentType.includes("text/plain") &&
        !contentType.includes("application/xhtml")
      ) {
        return null;
      }
      const { title, text } = htmlToPlainText(response.body);
      if (!text && !extractableJobHtml(response.body)) return null;
      const markdown = mergeJobPostingFacts(text, response.body);
      if (!markdown) return null;
      return {
        rawHtml: response.body,
        page: {
          url: response.url,
          ...(title ? { title } : {}),
          markdown,
          source: "http",
        },
      };
    } catch {
      return null;
    }
  }
}

/**
 * Builds the default page extractor from environment variables:
 * - `FIRECRAWL_BASE_URL` (e.g. `http://firecrawl:3002`)
 * - `FIRECRAWL_API_KEY` (optional Bearer token)
 * - `FIRECRAWL_MODE`: `firecrawl-first` | `lightweight-first` (default `lightweight-first`)
 */
export function createFirecrawlExtractor(
  env: NodeJS.ProcessEnv = process.env,
  options: Omit<FirecrawlClientOptions, "baseUrl" | "apiKey" | "defaultMode"> = {},
): FirecrawlClient {
  const modeRaw = env.FIRECRAWL_MODE?.trim().toLowerCase();
  const defaultMode: PageExtractionMode =
    modeRaw === "firecrawl-first" ? "firecrawl-first" : "lightweight-first";
  return new FirecrawlClient({
    baseUrl: env.FIRECRAWL_BASE_URL?.trim() || undefined,
    apiKey: env.FIRECRAWL_API_KEY?.trim() || undefined,
    defaultMode,
    ...options,
  });
}
