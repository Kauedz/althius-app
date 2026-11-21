import type {
  AdapterContext,
  WebSearchHit,
  WebSearchProvider,
  WebSearchRequest,
} from "@althius/adapter-kit";
import { z } from "zod";
import { combineSignals } from "./connector-safety.js";

const ENDPOINT = "https://api.tavily.com/search";
/** The most results one Tavily search returns. */
export const TAVILY_MAX_RESULTS = 20;
const MAX_SNIPPET_CHARS = 2_000;

const responseSchema = z.object({
  results: z.array(
    z.object({
      url: z.string().max(8_192),
      title: z.string().nullable().optional(),
      content: z.string().nullable().optional(),
    }),
  ),
});

/** Machine-readable reason why a web search answer could not be used. */
export type WebSearchErrorCode = "http" | "captcha" | "invalid_response" | "invalid_request";

/** A web search answer that could not be used, with the status the shared retry policy reads. */
export class WebSearchError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: WebSearchErrorCode,
  ) {
    super(message);
    this.name = "WebSearchError";
  }
}

/** Web search on the operator's own Tavily key. Search only: pages are still read by the builtin web_fetch. */
export class TavilyWebSearchProvider implements WebSearchProvider {
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: { apiKey: string; fetcher?: typeof fetch }) {
    this.fetcher = options.fetcher ?? fetch;
  }

  describe() {
    return {
      id: "tavily",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, keyless: false, native: false },
    };
  }

  async search(request: WebSearchRequest, context: AdapterContext): Promise<WebSearchHit[]> {
    const query = request.query.trim();
    if (!query) throw new WebSearchError("query is required");
    const maxResults = Math.min(
      TAVILY_MAX_RESULTS,
      Math.max(1, Math.floor(request.maxResults ?? 5)),
    );
    const response = await this.fetcher(ENDPOINT, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        query,
        search_depth: "basic",
        topic: "general",
        max_results: maxResults,
        include_answer: false,
        include_raw_content: false,
        include_images: false,
      }),
      signal: combineSignals(request.signal, context.signal),
    });
    if (!response.ok) {
      throw new WebSearchError(`Web search answered ${response.status}`, response.status);
    }
    const parsed = responseSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new WebSearchError("Web search answered in an unknown shape");
    return parsed.data.results.flatMap((result) => {
      const url = publicUrl(result.url);
      if (!url) return [];
      return [
        {
          url,
          title: result.title?.trim() || url,
          snippet: (result.content ?? "").slice(0, MAX_SNIPPET_CHARS),
        },
      ];
    });
  }
}

export function publicUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The keyed web search the operator chose for discovery, or none. `WEB_SEARCH_PROVIDER` names it
 * and `WEB_SEARCH_API_KEY` holds its key; without both, discovery goes straight to the map as before.
 */
export function createKeyedWebSearch(
  env: NodeJS.ProcessEnv = process.env,
  fetcher?: typeof fetch,
): WebSearchProvider | undefined {
  const kind = env.WEB_SEARCH_PROVIDER?.trim().toLowerCase();
  if (!kind || kind === "disabled" || kind === "off") return undefined;
  if (kind !== "tavily") throw new Error(`Unknown web search provider "${kind}"`);
  const apiKey = env.WEB_SEARCH_API_KEY?.trim();
  if (!apiKey) return undefined;
  return new TavilyWebSearchProvider({ apiKey, ...(fetcher ? { fetcher } : {}) });
}
