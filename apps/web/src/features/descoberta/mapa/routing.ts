import { haversineKm } from "@althius/contracts";
import { distancePointToPolylineKm } from "./geo";
import type {
  ComputedRoute,
  CorridorCompany,
  DescobertaCompany,
  RouteLeg,
  RouteStop,
} from "./types";

/** Maximum number of stops supported in the route planner (matches Driva & Google Maps waypoint limits). */
export const MAX_ROUTE_STOPS = 20;

/** Default driving corridor width (km) for surfacing nearby companies along the route. */
export const DEFAULT_CORRIDOR_KM = 1.5;

const DEV_PUBLIC_OSRM_URL = "https://router.project-osrm.org";

/**
 * Resolves the OSRM server base URL.
 * - Uses an explicit override or `VITE_OSRM_URL` when configured.
 * - Falls back to the public demo OSRM server ONLY in dev (`import.meta.env.DEV`), never in production.
 */
export function resolveOsrmBaseUrl(override?: string | null): string | null {
  const configured =
    override?.trim() ||
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_OSRM_URL?.trim()) ||
    "";
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof import.meta !== "undefined" && import.meta.env?.DEV) {
    return DEV_PUBLIC_OSRM_URL;
  }
  return null;
}

/** Moves a stop from `fromIndex` to `toIndex`, returning a new array without mutating the original. */
export function reorderRouteStops(
  stops: readonly RouteStop[],
  fromIndex: number,
  toIndex: number,
): RouteStop[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= stops.length ||
    toIndex >= stops.length
  ) {
    return [...stops];
  }
  const next = [...stops];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) next.splice(toIndex, 0, moved);
  return next;
}

/** Converts a `DescobertaCompany` into a `RouteStop` if it has coordinates. */
export function companyToRouteStop(company: DescobertaCompany): RouteStop | null {
  if (company.latitude === null || company.longitude === null) return null;
  const address = [company.street, company.number, company.district].filter(Boolean).join(", ");
  return {
    id: company.cnpj,
    cnpj: company.cnpj,
    name: company.tradeName?.trim() || company.legalName?.trim() || company.cnpj,
    tradeName: company.tradeName,
    address: address || null,
    city: company.city,
    state: company.state,
    latitude: company.latitude,
    longitude: company.longitude,
  };
}

/**
 * Builds a shareable Google Maps driving directions URL with origin, destination, and waypoints.
 * Works cleanly for 1 to 20 stops without requiring any Google Maps API key.
 */
export function buildGoogleMapsDirectionsUrl(stops: readonly RouteStop[]): string {
  if (stops.length === 0) return "https://www.google.com/maps";
  const fmt = (stop: RouteStop) => `${stop.latitude.toFixed(6)},${stop.longitude.toFixed(6)}`;
  if (stops.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fmt(stops[0]!))}`;
  }
  const origin = fmt(stops[0]!);
  const destination = fmt(stops[stops.length - 1]!);
  const waypoints = stops.slice(1, -1).map(fmt);
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: "driving",
  });
  if (waypoints.length > 0) {
    params.set("waypoints", waypoints.join("|"));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** Fallback straight-line route with realistic urban road-factor (1.25×) and average 38 km/h speed. */
export function estimateStraightLineRoute(stops: readonly RouteStop[]): ComputedRoute {
  const geometry: [number, number][] = stops.map((s) => [s.longitude, s.latitude]);
  const legs: RouteLeg[] = [];
  let distanceMeters = 0;
  let durationSeconds = 0;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    const roadKm = haversineKm(a.latitude, a.longitude, b.latitude, b.longitude) * 1.25;
    const legMeters = Math.round(roadKm * 1000);
    const legSeconds = Math.max(60, Math.round((roadKm / 38) * 3600));
    legs.push({ distanceMeters: legMeters, durationSeconds: legSeconds });
    distanceMeters += legMeters;
    durationSeconds += legSeconds;
  }
  return {
    geometry,
    distanceMeters,
    durationSeconds,
    legs,
    source: "straight-line",
  };
}

type OsrmRouteResponse = {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: { type?: string; coordinates?: [number, number][] };
    legs?: Array<{ distance?: number; duration?: number }>;
  }>;
};

/**
 * Fetches a driving route through `stops` from the configured OSRM endpoint, degrading safely to
 * an offline haversine estimate if OSRM is not configured or unreachable.
 */
export async function fetchRoute(
  stops: readonly RouteStop[],
  options: { osrmBaseUrl?: string | null; signal?: AbortSignal; fetcher?: typeof fetch } = {},
): Promise<ComputedRoute | null> {
  if (stops.length < 2) return null;
  const capped = stops.slice(0, MAX_ROUTE_STOPS);
  const baseUrl = resolveOsrmBaseUrl(options.osrmBaseUrl);
  if (!baseUrl) {
    return estimateStraightLineRoute(capped);
  }

  const coords = capped.map((s) => `${s.longitude.toFixed(6)},${s.latitude.toFixed(6)}`).join(";");
  const url = `${baseUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`;
  const runFetch = options.fetcher ?? fetch;

  try {
    const response = await runFetch(url, {
      method: "GET",
      signal: options.signal,
    });
    if (!response.ok) return estimateStraightLineRoute(capped);
    const payload = (await response.json()) as OsrmRouteResponse;
    const route = payload.routes?.[0];
    const geometry = route?.geometry?.coordinates;
    if (payload.code !== "Ok" || !route || !Array.isArray(geometry) || geometry.length < 2) {
      return estimateStraightLineRoute(capped);
    }
    return {
      geometry,
      distanceMeters: Math.round(route.distance ?? 0),
      durationSeconds: Math.round(route.duration ?? 0),
      legs: (route.legs ?? []).map((leg) => ({
        distanceMeters: Math.round(leg.distance ?? 0),
        durationSeconds: Math.round(leg.duration ?? 0),
      })),
      source: "osrm",
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return estimateStraightLineRoute(capped);
  }
}

/**
 * Filters candidate companies to those lying within `corridorKm` (typically 1–2 km) of the active
 * route geometry, excluding companies already in the route stops.
 */
export function filterCorridorCompanies(
  companies: readonly DescobertaCompany[],
  route: ComputedRoute | null,
  corridorKm: number,
  excludeCnpjs: ReadonlySet<string>,
  limit = 60,
): CorridorCompany[] {
  if (!route || route.geometry.length < 2 || corridorKm <= 0) return [];
  const matches: CorridorCompany[] = [];
  for (const company of companies) {
    if (company.latitude === null || company.longitude === null) continue;
    if (excludeCnpjs.has(company.cnpj)) continue;
    const distance = distancePointToPolylineKm(company.latitude, company.longitude, route.geometry);
    if (distance <= corridorKm) {
      matches.push({ ...company, distanceToRouteKm: distance });
    }
  }
  matches.sort((a, b) => a.distanceToRouteKm - b.distanceToRouteKm);
  return matches.slice(0, limit);
}

/** Keeps at most `maxPoints` of a `[lng, lat]` path, evenly spaced, always with both ends. */
export function simplifyPath(
  path: readonly [number, number][],
  maxPoints: number,
): [number, number][] {
  if (path.length <= maxPoints) return path.map(([lng, lat]) => [lng, lat]);
  const step = (path.length - 1) / (maxPoints - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const point = path[Math.round(i * step)]!;
    out.push([point[0], point[1]]);
  }
  return out;
}
