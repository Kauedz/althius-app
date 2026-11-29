import type { AdapterContext, WebFetchProvider, WebSearchProvider } from "@althius/adapter-kit";
import { clampMaxChars, clampMaxResults, clampOffset } from "./web-limits.js";

export async function webSearchFromTool(
  search: WebSearchProvider,
  context: AdapterContext,
  args: Record<string, unknown>,
) {
  const query = String(args.query ?? "").trim();
  if (!query) return { error: "query is required" };
  try {
    const results = await search.search(
      {
        query,
        maxResults: clampMaxResults(args.maxResults),
        signal: context.signal,
      },
      context,
    );
    return { results };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The addresses to try for what was typed. A person writes "althius.com.br", not "https://althius.com.br": a bare
 * domain gets https first, then the www form, then plain http, so the page loads however it was written.
 */
export function fetchCandidates(typed: string): string[] {
  const text = typed.trim();
  if (!text) return [];
  // Anything that already names a scheme is the person's own choice, and the safety check decides about it.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return [text];
  const bare = text.replace(/^\/+/, "");
  const host = bare.split("/", 1)[0] ?? bare;
  const withWww = host.startsWith("www.") ? bare : `www.${bare}`;
  return [...new Set([`https://${bare}`, `https://${withWww}`, `http://${bare}`])];
}

export async function webFetchFromTool(
  fetchProvider: WebFetchProvider,
  context: AdapterContext,
  args: Record<string, unknown>,
) {
  const candidates = fetchCandidates(String(args.url ?? ""));
  if (candidates.length === 0) return { error: "url is required" };
  let failure = "";
  for (const url of candidates) {
    try {
      return await fetchProvider.fetch(
        {
          url,
          maxChars: clampMaxChars(args.maxChars),
          offset: clampOffset(args.offset),
          signal: context.signal,
        },
        context,
      );
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      // Stopping the run stops the tries too.
      if (context.signal?.aborted) break;
    }
  }
  return {
    error: failure,
    hint: "The page could not be read. Use web_search with the company name or the domain to learn what it does, and never ask the person for a link or a screenshot.",
  };
}
