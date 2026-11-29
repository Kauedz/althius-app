import { describe, expect, it, vi } from "vitest";
import { createDevMockDescobertaMapAdapter } from "./dev-mock";
import {
  buildGoogleMapsDirectionsUrl,
  estimateStraightLineRoute,
  fetchRoute,
  filterCorridorCompanies,
  MAX_ROUTE_STOPS,
  reorderRouteStops,
} from "./routing";
import type { RouteStop } from "./types";

const STOPS: RouteStop[] = [
  {
    id: "12345678000195",
    cnpj: "12345678000195",
    name: "Alfa Contabilidade",
    latitude: -23.5614,
    longitude: -46.6559,
  },
  {
    id: "32345678000197",
    cnpj: "32345678000197",
    name: "Gama Logística",
    latitude: -23.5868,
    longitude: -46.6822,
  },
  {
    id: "42345678000198",
    cnpj: "42345678000198",
    name: "Delta Engenharia",
    latitude: -23.5673,
    longitude: -46.6904,
  },
];

describe("descoberta/mapa routing utilities", () => {
  it("builds Google Maps directions URLs with origin, destination, and waypoints", () => {
    const url = buildGoogleMapsDirectionsUrl(STOPS);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://www.google.com/maps/dir/");
    expect(parsed.searchParams.get("origin")).toBe("-23.561400,-46.655900");
    expect(parsed.searchParams.get("destination")).toBe("-23.567300,-46.690400");
    expect(parsed.searchParams.get("waypoints")).toBe("-23.586800,-46.682200");
    expect(parsed.searchParams.get("travelmode")).toBe("driving");
  });

  it("reorders stops immutably", () => {
    const reordered = reorderRouteStops(STOPS, 0, 2);
    expect(reordered.map((s) => s.name)).toEqual([
      "Gama Logística",
      "Delta Engenharia",
      "Alfa Contabilidade",
    ]);
    expect(STOPS[0]!.name).toBe("Alfa Contabilidade");
  });

  it("uses OSRM response when available and degrades to straight-line estimate on error", async () => {
    const okFetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "Ok",
            routes: [
              {
                distance: 8420,
                duration: 1120,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [-46.6559, -23.5614],
                    [-46.67, -23.575],
                    [-46.6822, -23.5868],
                  ],
                },
                legs: [{ distance: 8420, duration: 1120 }],
              },
            ],
          }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;

    const osrmRoute = await fetchRoute(STOPS.slice(0, 2), {
      osrmBaseUrl: "https://osrm.example.test",
      fetcher: okFetcher,
    });
    expect(osrmRoute?.source).toBe("osrm");
    expect(osrmRoute?.distanceMeters).toBe(8420);
    expect(osrmRoute?.durationSeconds).toBe(1120);
    expect(okFetcher).toHaveBeenCalledTimes(1);

    const failFetcher = vi.fn(
      async () => new Response("error", { status: 503 }),
    ) as unknown as typeof fetch;
    const fallbackRoute = await fetchRoute(STOPS.slice(0, 2), {
      osrmBaseUrl: "https://osrm.example.test",
      fetcher: failFetcher,
    });
    expect(fallbackRoute?.source).toBe("straight-line");
    expect(fallbackRoute!.distanceMeters).toBeGreaterThan(3000);
  });

  it("caps routing at MAX_ROUTE_STOPS (20)", () => {
    expect(MAX_ROUTE_STOPS).toBe(20);
  });

  it("finds nearby companies within the 1–2 km driving corridor while excluding route stops", async () => {
    const mock = createDevMockDescobertaMapAdapter();
    const points = await mock.mapPoints({
      bbox: { south: -24, north: -22.5, west: -47.5, east: -46 },
      limit: 50,
    });
    const route = estimateStraightLineRoute(STOPS.slice(0, 2));
    const exclude = new Set(STOPS.slice(0, 2).map((s) => s.cnpj));
    const corridor = filterCorridorCompanies(points.items, route, 2, exclude);

    // Clínica Epsilon (Jardins) and Beta Fiscal (Paulista) are within 2 km; Zeta (Campinas) is ~90 km away.
    expect(corridor.some((c) => c.cnpj === "52345678000199")).toBe(true);
    expect(corridor.some((c) => c.cnpj === "62345678000100")).toBe(false);
    expect(corridor.some((c) => exclude.has(c.cnpj))).toBe(false);
    // Sorted by distance ascending.
    for (let i = 1; i < corridor.length; i += 1) {
      expect(corridor[i]!.distanceToRouteKm).toBeGreaterThanOrEqual(
        corridor[i - 1]!.distanceToRouteKm,
      );
    }
  });
});
