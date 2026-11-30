import type { WebSearchHit, WebSearchProvider } from "@althius/adapter-kit";
import { extractGoogleRating, type PageExtractor } from "./firecrawl-client.js";

export type MapsRatingLookup = {
  name: string;
  city?: string | undefined;
  state?: string | undefined;
  domain?: string | undefined;
};

export type MapsRatingResult = {
  rating?: number;
  reviews?: number;
  mapsUrl?: string;
  source: "google_places" | "google_maps" | "none";
};

export type MapsRatingVerifier = {
  verify(company: MapsRatingLookup, signal?: AbortSignal): Promise<MapsRatingResult>;
};

const PLACES_FIND_URL = "https://maps.googleapis.com/maps/api/place/findplacefromtext/json";

export function placesApiKeyFromEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const key =
    env.GOOGLE_PLACES_API_KEY?.trim() ||
    env.GOOGLE_MAPS_API_KEY?.trim() ||
    env.GOOGLE_PLACES_KEY?.trim();
  return key || undefined;
}

export function mapsSearchQuery(company: MapsRatingLookup): string {
  return [company.name, company.city, company.state, "Google Maps"].filter(Boolean).join(" ");
}

export function ratingFromSearchHits(hits: readonly WebSearchHit[]): MapsRatingResult {
  for (const hit of hits) {
    const text = `${hit.title ?? ""}\n${hit.snippet ?? ""}\n${hit.url ?? ""}`;
    const parsed = extractGoogleRating(text);
    const mapsUrl =
      typeof hit.url === "string" && /google\.[^/]*\/maps/i.test(hit.url) ? hit.url : undefined;
    if (parsed.rating !== undefined || parsed.reviews !== undefined) {
      return {
        ...parsed,
        ...(mapsUrl ? { mapsUrl } : {}),
        source: "google_maps",
      };
    }
  }
  const mapsHit = hits.find(
    (hit) => typeof hit.url === "string" && /google\.[^/]*\/maps/i.test(hit.url),
  );
  if (mapsHit?.url) return { mapsUrl: mapsHit.url, source: "none" };
  return { source: "none" };
}

export function ratingFromPlaceFind(payload: unknown): MapsRatingResult {
  const body =
    payload && typeof payload === "object" ? (payload as Record<string, unknown>) : undefined;
  const candidates = Array.isArray(body?.candidates) ? body.candidates : [];
  const first =
    candidates[0] && typeof candidates[0] === "object"
      ? (candidates[0] as Record<string, unknown>)
      : undefined;
  if (!first) return { source: "none" };
  const rating = typeof first.rating === "number" ? first.rating : undefined;
  const reviews =
    typeof first.user_ratings_total === "number" ? Math.round(first.user_ratings_total) : undefined;
  const placeId = typeof first.place_id === "string" ? first.place_id : undefined;
  const mapsUrl = placeId
    ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`
    : undefined;
  if (rating === undefined && reviews === undefined)
    return { source: "none", ...(mapsUrl ? { mapsUrl } : {}) };
  return {
    ...(rating !== undefined ? { rating } : {}),
    ...(reviews !== undefined ? { reviews } : {}),
    ...(mapsUrl ? { mapsUrl } : {}),
    source: "google_places",
  };
}

export function createMapsRatingVerifier(deps: {
  search?: Pick<WebSearchProvider, "search"> | undefined;
  extractor?: PageExtractor | undefined;
  placesKey?: string | undefined;
  fetchImpl?: typeof fetch;
}): MapsRatingVerifier {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const placesKey = deps.placesKey ?? placesApiKeyFromEnv();

  return {
    async verify(company, signal) {
      if (placesKey) {
        try {
          const input = [company.name, company.city, company.state].filter(Boolean).join(" ");
          const url = new URL(PLACES_FIND_URL);
          url.searchParams.set("input", input);
          url.searchParams.set("inputtype", "textquery");
          url.searchParams.set("fields", "place_id,name,rating,user_ratings_total");
          url.searchParams.set("language", "pt-BR");
          url.searchParams.set("key", placesKey);
          const response = await fetchImpl(url, { signal });
          if (response.ok) {
            const fromPlaces = ratingFromPlaceFind(await response.json());
            if (fromPlaces.rating !== undefined || fromPlaces.reviews !== undefined)
              return fromPlaces;
          }
        } catch {
          // Fall through to SearXNG / Firecrawl.
        }
      }

      if (!deps.search) return { source: "none" };
      let hits: WebSearchHit[] = [];
      try {
        hits = await deps.search.search(
          { query: mapsSearchQuery(company), maxResults: 8, ...(signal ? { signal } : {}) },
          {
            operationId: "discovery-maps-rating",
            traceId: "",
            spaceId: "",
            userId: "",
            signal: signal ?? new AbortController().signal,
          },
        );
      } catch {
        return { source: "none" };
      }
      const fromHits = ratingFromSearchHits(hits);
      if (fromHits.rating !== undefined) return fromHits;
      if (deps.extractor && fromHits.mapsUrl) {
        try {
          const page = await deps.extractor.extract(fromHits.mapsUrl, { signal, waitFor: 2_000 });
          if (page?.markdown) {
            const parsed = extractGoogleRating(`${page.title ?? ""}\n${page.markdown}`);
            if (parsed.rating !== undefined || parsed.reviews !== undefined) {
              return { ...parsed, mapsUrl: fromHits.mapsUrl, source: "google_maps" };
            }
          }
        } catch {
          return fromHits;
        }
      }
      return fromHits;
    },
  };
}
