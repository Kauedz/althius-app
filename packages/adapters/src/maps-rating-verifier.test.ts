import type { WebSearchHit } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  createMapsRatingVerifier,
  mapsSearchQuery,
  ratingFromPlaceFind,
  ratingFromSearchHits,
} from "./maps-rating-verifier.js";

describe("maps rating verifier", () => {
  it("builds a national query when no city is set", () => {
    expect(mapsSearchQuery({ name: "Contabilíssimo" })).toBe("Contabilíssimo Google Maps");
    expect(mapsSearchQuery({ name: "Pjotei", city: "Maringá", state: "PR" })).toBe(
      "Pjotei Maringá PR Google Maps",
    );
  });

  it("reads a rating from a Places Find Place payload", () => {
    expect(
      ratingFromPlaceFind({
        candidates: [{ place_id: "abc", rating: 4.7, user_ratings_total: 128 }],
      }),
    ).toEqual({
      rating: 4.7,
      reviews: 128,
      mapsUrl: "https://www.google.com/maps/place/?q=place_id:abc",
      source: "google_places",
    });
  });

  it("reads a rating from indexed Google Maps snippets", () => {
    const hits: WebSearchHit[] = [
      {
        title: "Yellow Contabilidade — Google Maps",
        url: "https://www.google.com/maps/place/Yellow",
        snippet: "Nota 4,8 de 5 · 42 avaliações",
      },
    ];
    const parsed = ratingFromSearchHits(hits);
    expect(parsed.source).toBe("google_maps");
    expect(parsed.rating).toBe(4.8);
    expect(parsed.reviews).toBe(42);
  });

  it("prefers Google Places when a key is present, otherwise SearXNG", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ place_id: "p1", rating: 4.9, user_ratings_total: 20 }] }),
    })) as unknown as typeof fetch;
    const search = { search: vi.fn(async () => []) };
    const places = createMapsRatingVerifier({
      placesKey: "test-key",
      fetchImpl,
      search,
    });
    await expect(places.verify({ name: "Alldax" })).resolves.toMatchObject({
      rating: 4.9,
      reviews: 20,
      source: "google_places",
    });
    expect(search.search).not.toHaveBeenCalled();

    const searx = createMapsRatingVerifier({
      search: {
        search: vi.fn(async () => [
          {
            title: "Alldax",
            url: "https://maps.google.com/?cid=1",
            snippet: "4.6 / 5 estrelas · 15 avaliações",
          },
        ]),
      },
    });
    await expect(searx.verify({ name: "Alldax" })).resolves.toMatchObject({
      rating: 4.6,
      reviews: 15,
      source: "google_maps",
    });
  });
});
