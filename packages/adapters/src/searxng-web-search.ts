import type {
  AdapterContext,
  WebSearchHit,
  WebSearchProvider,
  WebSearchRequest,
} from "@althius/adapter-kit";
import { MAX_INVESTIGATION_PAGES_PER_SEARCH } from "@althius/contracts";
import { z } from "zod";
import { combineSignals } from "./connector-safety.js";
import { publicUrl, WebSearchError } from "./tavily-web-search.js";

/** Default internal Docker address for the self-hosted SearXNG container. */
export const SEARXNG_DEFAULT_URL = "http://searxng:8080";
/** Default language tag requested from SearXNG for Brazilian discovery queries. */
export const SEARXNG_DEFAULT_LANGUAGE = "pt-BR";
/** Maximum results returned from one SearXNG search call. */
export const SEARXNG_MAX_RESULTS = 20;
const MAX_SNIPPET_CHARS = 2_000;

const CAPTCHA_PATTERN = /captcha|verify you are human|bot\s*check|challenge/i;

const responseSchema = z.object({
  results: z.array(
    z.object({
      url: z.string().max(8_192),
      title: z.string().nullable().optional(),
      content: z.string().nullable().optional(),
      engine: z.string().nullable().optional(),
      engines: z.array(z.string()).optional(),
    }),
  ),
  unresponsive_engines: z.array(z.array(z.string())).optional(),
});

/** Validates and normalizes the base URL of a SearXNG instance. */
export function parseSearxngUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new WebSearchError("SEARXNG_URL is required", undefined, "invalid_request");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new WebSearchError(`Invalid SearXNG URL "${trimmed}"`, undefined, "invalid_request");
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new WebSearchError(`Invalid SearXNG URL "${trimmed}"`, undefined, "invalid_request");
  }
  return url.href.replace(/\/+$/, "");
}

/**
 * Brave sometimes returns a privacy redirect as `/go/v1/...` or `http:///go/v1/...`
 * (empty host). Rewrite it to the Brave host so the page can be fetched.
 */
export function normalizeSearxngResultUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const brave = trimmed.match(
    /^(?:https?:\/\/\/|https?:\/\/search\.brave\.com\/|\/)?(go\/v1\/.+)$/i,
  );
  if (brave) return publicUrl(`https://search.brave.com/${brave[1]}`);
  return publicUrl(trimmed);
}

function hasCaptchaInUnresponsive(unresponsive: string[][] | undefined): boolean {
  if (!unresponsive?.length) return false;
  return unresponsive.some((entry) => entry.some((part) => CAPTCHA_PATTERN.test(part)));
}

/**
 * Self-hosted SearXNG metasearch adapter for discovery. Calls `GET /search?q=...&format=json&language=pt-BR`
 * and returns title, url, snippet, and the originating search engine.
 */
export class SearxngWebSearchProvider implements WebSearchProvider {
  private readonly baseUrl: string;
  private readonly language: string;
  private readonly fetcher: typeof fetch;

  constructor(options: { baseUrl?: string; language?: string; fetcher?: typeof fetch } = {}) {
    this.baseUrl = parseSearxngUrl(options.baseUrl ?? SEARXNG_DEFAULT_URL);
    this.language = options.language?.trim() || SEARXNG_DEFAULT_LANGUAGE;
    this.fetcher = options.fetcher ?? fetch;
  }

  describe() {
    return {
      id: "searxng",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, keyless: true, native: false },
    };
  }

  async search(request: WebSearchRequest, context: AdapterContext): Promise<WebSearchHit[]> {
    const query = request.query.trim();
    if (!query) throw new WebSearchError("query is required", undefined, "invalid_request");
    const maxResults = Math.min(
      Math.min(SEARXNG_MAX_RESULTS, MAX_INVESTIGATION_PAGES_PER_SEARCH),
      Math.max(1, Math.floor(request.maxResults ?? SEARXNG_MAX_RESULTS)),
    );
    const endpoint = new URL(`${this.baseUrl}/search`);
    endpoint.searchParams.set("q", query);
    endpoint.searchParams.set("format", "json");
    endpoint.searchParams.set("language", this.language);
    if (request.timeRange) endpoint.searchParams.set("time_range", request.timeRange);

    const response = await this.fetcher(endpoint.href, {
      method: "GET",
      headers: {
        accept: "application/json",
      },
      signal: combineSignals(request.signal, context.signal),
    });

    if (!response.ok) {
      const detail =
        response.status === 403
          ? "SearXNG answered 403 (ensure search.formats includes json)"
          : `SearXNG answered ${response.status}`;
      throw new WebSearchError(detail, response.status, "http");
    }

    const rawBody = await response.text().catch(() => "");
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      if (CAPTCHA_PATTERN.test(rawBody)) {
        throw new WebSearchError("SearXNG returned a captcha page", 429, "captcha");
      }
      throw new WebSearchError(
        "SearXNG answered in an unknown shape",
        undefined,
        "invalid_response",
      );
    }

    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new WebSearchError(
        "SearXNG answered in an unknown shape",
        undefined,
        "invalid_response",
      );
    }

    const hits = parsed.data.results
      .flatMap((result): WebSearchHit[] => {
        const url = normalizeSearxngResultUrl(result.url);
        if (!url) return [];
        const engine =
          result.engine?.trim() || result.engines?.find((item) => item.trim())?.trim() || undefined;
        return [
          {
            url,
            title: result.title?.trim() || url,
            snippet: (result.content ?? "").slice(0, MAX_SNIPPET_CHARS),
            ...(engine ? { engine } : {}),
          },
        ];
      })
      .slice(0, maxResults);

    if (hits.length === 0 && hasCaptchaInUnresponsive(parsed.data.unresponsive_engines)) {
      throw new WebSearchError("SearXNG upstream engines hit captcha", 429, "captcha");
    }

    return hits;
  }
}
