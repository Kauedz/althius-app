import { BRAZIL_STATES, haversineKm } from "@althius/contracts";
import type { BrazilStateCode } from "../../../lib/maps/brazil-states";
import { BRAZIL_STATE_CENTERS, BRAZIL_STATE_PATHS } from "../../../lib/maps/brazil-states";
import type { BBox, CompanyPointGroup, DescobertaCompany, MapZoomTier } from "./types";

/** Brazil bounding box in WGS84 `[west, south]` to `[east, north]`. */
export const BRAZIL_BOUNDS: [[number, number], [number, number]] = [
  [-74.1, -33.9],
  [-34.7, 5.4],
];

export const BRAZIL_DEFAULT_BBOX: BBox = {
  west: -74.1,
  south: -33.9,
  east: -34.7,
  north: 5.4,
};

/** Zoom thresholds separating UF choropleth, server cluster bubbles, and individual company points. */
export const UF_MAX_ZOOM = 5.5;
export const CLUSTER_MAX_ZOOM = 11.5;

export function zoomTierFor(zoom: number, truncatedPoints = false): MapZoomTier {
  if (zoom < UF_MAX_ZOOM) return "uf";
  if (zoom < CLUSTER_MAX_ZOOM || truncatedPoints) return "clusters";
  return "points";
}

const STATE_NAME_BY_CODE = new Map<string, string>(
  BRAZIL_STATES.map((state) => [state.code, state.name]),
);

export function stateNameOf(code: string): string {
  return STATE_NAME_BY_CODE.get(code.toUpperCase()) ?? code.toUpperCase();
}

/** Center `[longitude, latitude]` of a Brazilian state from the IBGE state mesh. */
export function stateCenterLngLat(code: string): [number, number] | null {
  const upper = code.toUpperCase() as BrazilStateCode;
  const center = BRAZIL_STATE_CENTERS[upper];
  if (!center) return null;
  return [center.x / 1000, -center.y / 1000];
}

/**
 * Parses an IBGE SVG path from `BRAZIL_STATE_PATHS` (`M`, `l`, `h`, `v`, `Z`, coordinates in
 * thousandths of a degree) into WGS84 GeoJSON polygon rings (`[lng, lat]`).
 */
export function parseBrazilStatePathToPolygons(pathData: string): [number, number][][][] {
  const tokens = pathData.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return [];

  const polygons: [number, number][][][] = [];
  let ring: [number, number][] = [];
  let x = 0;
  let y = 0;
  let cmd = "";
  let i = 0;

  const closeCurrentRing = () => {
    if (ring.length >= 3) {
      const first = ring[0]!;
      const last = ring[ring.length - 1]!;
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
      }
      polygons.push([ring]);
    }
    ring = [];
  };

  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/^[A-Za-z]$/.test(token)) {
      cmd = token;
      i += 1;
      if (cmd === "Z" || cmd === "z") {
        closeCurrentRing();
      }
      continue;
    }

    if (cmd === "M") {
      closeCurrentRing();
      x = Number(token);
      y = Number(tokens[i + 1] ?? 0);
      i += 2;
      ring.push([x / 1000, y / 1000]);
      cmd = "L";
    } else if (cmd === "L") {
      x = Number(token);
      y = Number(tokens[i + 1] ?? 0);
      i += 2;
      ring.push([x / 1000, y / 1000]);
    } else if (cmd === "l") {
      x += Number(token);
      y += Number(tokens[i + 1] ?? 0);
      i += 2;
      ring.push([x / 1000, y / 1000]);
    } else if (cmd === "h") {
      x += Number(token);
      i += 1;
      ring.push([x / 1000, y / 1000]);
    } else if (cmd === "H") {
      x = Number(token);
      i += 1;
      ring.push([x / 1000, y / 1000]);
    } else if (cmd === "v") {
      y += Number(token);
      i += 1;
      ring.push([x / 1000, y / 1000]);
    } else if (cmd === "V") {
      y = Number(token);
      i += 1;
      ring.push([x / 1000, y / 1000]);
    } else {
      i += 1;
    }
  }
  closeCurrentRing();
  return polygons;
}

export type ChoroplethBand = {
  /** Band index 1..5 (0 is reserved for zero companies). */
  level: 1 | 2 | 3 | 4 | 5;
  min: number;
  max: number | null;
  label: string;
};

const NICE_STEPS = [1, 1.5, 2, 3, 4, 5, 7.5] as const;

/** Rounds a raw threshold down to a clean human-friendly boundary. */
function niceFloor(value: number): number {
  if (value <= 1) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const frac = value / base;
  for (let i = NICE_STEPS.length - 1; i >= 0; i -= 1) {
    const step = NICE_STEPS[i]!;
    if (frac >= step) return Math.floor(step * base);
  }
  return Math.floor(base);
}

/** Returns the next clean boundary strictly above `value`. */
function nextNiceStep(value: number): number {
  if (value < 1) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  for (const step of NICE_STEPS) {
    const candidate = Math.floor(step * base);
    if (candidate > value) return candidate;
  }
  return Math.floor(10 * base);
}

/**
 * Compact Portuguese count formatting matching Driva's cluster bubbles ("88,8 mil", "1,2 mi", "450").
 */
export function formatCompactCount(value: number, locale = "pt-BR"): string {
  const safe = Math.max(0, Math.round(value));
  if (safe < 1_000) return safe.toLocaleString(locale);
  if (safe < 1_000_000) {
    const k = safe / 1_000;
    const digits = k < 100 ? 1 : 0;
    const formatted = k.toLocaleString(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    return `${formatted.replace(/,0$/, "")} mil`;
  }
  const m = safe / 1_000_000;
  const formatted = m.toLocaleString(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${formatted.replace(/,0$/, "")} mi`;
}

/** Builds 5 dynamic, human-readable choropleth legend bands scaled to `maxCount`. */
export function computeChoroplethBands(maxCount: number, locale = "pt-BR"): ChoroplethBand[] {
  const ceiling = Math.max(50, maxCount);
  const rawSteps = [
    Math.max(1, niceFloor(ceiling * 0.05)),
    Math.max(5, niceFloor(ceiling * 0.15)),
    Math.max(15, niceFloor(ceiling * 0.35)),
    Math.max(35, niceFloor(ceiling * 0.65)),
  ];
  // Guarantee strictly increasing cutoffs with distinct compact labels so no band reads "2 mi – 2 mi".
  const cuts: number[] = [];
  for (const step of rawSteps) {
    const prev = cuts[cuts.length - 1] ?? 0;
    const prevStartLabel = prev > 0 ? formatCompactCount(prev + 1, locale) : null;
    let next = Math.max(prev + 1, Math.min(ceiling - 1, step));
    while (
      prevStartLabel !== null &&
      formatCompactCount(next, locale) === prevStartLabel &&
      next < ceiling - 1
    ) {
      const bumped = nextNiceStep(next);
      next = Math.min(ceiling - 1, bumped > next ? bumped : next + 1);
    }
    cuts.push(next);
  }
  const [c1, c2, c3, c4] = cuts as [number, number, number, number];
  return [
    { level: 1, min: 1, max: c1, label: `1 – ${formatCompactCount(c1, locale)}` },
    {
      level: 2,
      min: c1 + 1,
      max: c2,
      label: `${formatCompactCount(c1 + 1, locale)} – ${formatCompactCount(c2, locale)}`,
    },
    {
      level: 3,
      min: c2 + 1,
      max: c3,
      label: `${formatCompactCount(c2 + 1, locale)} – ${formatCompactCount(c3, locale)}`,
    },
    {
      level: 4,
      min: c3 + 1,
      max: c4,
      label: `${formatCompactCount(c3 + 1, locale)} – ${formatCompactCount(c4, locale)}`,
    },
    { level: 5, min: c4 + 1, max: null, label: `${formatCompactCount(c4 + 1, locale)}+` },
  ];
}

export function choroplethBandFor(count: number, bands: readonly ChoroplethBand[]): number {
  if (count <= 0) return 0;
  for (const band of bands) {
    if (band.max === null || count <= band.max) return band.level;
  }
  return 5;
}

export type BrazilStateFeature = {
  type: "Feature";
  id: string;
  properties: {
    code: BrazilStateCode;
    name: string;
    count: number;
    countLabel: string;
    band: number;
  };
  geometry: {
    type: "MultiPolygon";
    coordinates: [number, number][][][];
  };
};

export type BrazilStatesFeatureCollection = {
  type: "FeatureCollection";
  features: BrazilStateFeature[];
};

let cachedPolygons: Map<BrazilStateCode, [number, number][][][]> | null = null;

function statePolygonsMap(): Map<BrazilStateCode, [number, number][][][]> {
  if (!cachedPolygons) {
    cachedPolygons = new Map();
    for (const [code, path] of Object.entries(BRAZIL_STATE_PATHS) as [BrazilStateCode, string][]) {
      cachedPolygons.set(code, parseBrazilStatePathToPolygons(path));
    }
  }
  return cachedPolygons;
}

/** Builds a WebGL-ready GeoJSON FeatureCollection for the 27 Brazilian states with company counts. */
export function buildBrazilStatesGeoJson(
  countsByUf: ReadonlyMap<string, number>,
  bands: readonly ChoroplethBand[],
  locale = "pt-BR",
): BrazilStatesFeatureCollection {
  const polygons = statePolygonsMap();
  const features: BrazilStateFeature[] = [];
  for (const [code, coords] of polygons) {
    const count = countsByUf.get(code) ?? 0;
    features.push({
      type: "Feature",
      id: code,
      properties: {
        code,
        name: stateNameOf(code),
        count,
        countLabel: count > 0 ? formatCompactCount(count, locale) : "",
        band: choroplethBandFor(count, bands),
      },
      geometry: {
        type: "MultiPolygon",
        coordinates: coords,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Builds label anchor points at each state's center for WebGL symbol rendering. */
export function buildBrazilStateLabelsGeoJson(
  countsByUf: ReadonlyMap<string, number>,
  locale = "pt-BR",
) {
  return {
    type: "FeatureCollection" as const,
    features: (Object.keys(BRAZIL_STATE_CENTERS) as BrazilStateCode[])
      .map((code) => {
        const center = stateCenterLngLat(code);
        const count = countsByUf.get(code) ?? 0;
        if (!center || count <= 0) return null;
        return {
          type: "Feature" as const,
          properties: {
            code,
            count,
            label: `${code}\n${formatCompactCount(count, locale)}`,
          },
          geometry: {
            type: "Point" as const,
            coordinates: center,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null),
  };
}

/** Formats a 14-digit CNPJ as `00.000.000/0001-00`. */
export function formatCnpj(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 14) return raw;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

/** Formats a distance in km as `"450 m"` or `"2,4 km"`. */
export function formatDistanceKm(km: number, locale = "pt-BR"): string {
  if (!Number.isFinite(km) || km < 0) return "0 m";
  if (km < 1) return `${Math.round(km * 1000)} m`;
  const digits = km < 10 ? 1 : 0;
  return `${km.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;
}

/** Formats driving duration in seconds as `"18 min"` or `"1 h 25 min"`. */
export function formatDurationSeconds(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours} h` : `${hours} h ${String(mins).padStart(2, "0")} min`;
}

/** Best display name for a `DescobertaCompany`. */
export function companyDisplayName(
  company: Pick<DescobertaCompany, "tradeName" | "legalName" | "cnpj">,
): string {
  const trade = company.tradeName?.trim();
  if (trade) return trade;
  const legal = company.legalName?.trim();
  if (legal) return legal;
  return formatCnpj(company.cnpj);
}

/** Compact one-line address summary for popovers and panels. */
export function companyAddressLine(
  company: Pick<DescobertaCompany, "street" | "number" | "district" | "city" | "state">,
): string {
  const street = [company.street, company.number].filter(Boolean).join(", ");
  const place = [company.district, [company.city, company.state].filter(Boolean).join(" - ")]
    .filter(Boolean)
    .join(" · ");
  return [street, place].filter(Boolean).join(" — ");
}

/**
 * Groups companies sharing the same geographic coordinate (e.g. same CEP centroid or office
 * building) so clicking a point can open `"N empresas neste ponto"`.
 */
export function groupCompaniesByCoordinate(
  companies: readonly DescobertaCompany[],
  precision = 5,
): CompanyPointGroup[] {
  const factor = 10 ** precision;
  const buckets = new Map<string, CompanyPointGroup>();
  for (const company of companies) {
    if (company.latitude === null || company.longitude === null) continue;
    const lat = Math.round(company.latitude * factor) / factor;
    const lng = Math.round(company.longitude * factor) / factor;
    const key = `${lat},${lng}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.companies.push(company);
    } else {
      buckets.set(key, {
        key,
        latitude: company.latitude,
        longitude: company.longitude,
        companies: [company],
      });
    }
  }
  return [...buckets.values()];
}

/** Generates a geodesic GeoJSON polygon approximating a circle of `radiusKm` around `(lat, lng)`. */
export function buildCircleGeoJson(
  latitude: number,
  longitude: number,
  radiusKm: number,
  steps = 64,
) {
  const earthRadiusKm = 6371;
  const latRad = (latitude * Math.PI) / 180;
  const lngRad = (longitude * Math.PI) / 180;
  const angularDist = radiusKm / earthRadiusKm;
  const ring: [number, number][] = [];

  for (let i = 0; i <= steps; i += 1) {
    const bearing = (2 * Math.PI * i) / steps;
    const sinLat =
      Math.sin(latRad) * Math.cos(angularDist) +
      Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing);
    const ptLat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const ptLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(ptLat),
      );
    ring.push([(ptLng * 180) / Math.PI, (ptLat * 180) / Math.PI]);
  }

  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: { radiusKm },
        geometry: {
          type: "Polygon" as const,
          coordinates: [ring],
        },
      },
    ],
  };
}

/** Ray-casting point-in-polygon check (`polygon` in `[longitude, latitude]` order). */
export function pointInPolygon(
  longitude: number,
  latitude: number,
  polygon: readonly [number, number][],
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    const intersects =
      yi > latitude !== yj > latitude &&
      longitude < ((xj - xi) * (latitude - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Computes the WGS84 bounding box of a polygon (`[lng, lat][]`). */
export function polygonBBox(points: readonly [number, number][]): BBox | null {
  if (points.length < 2) return null;
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const [lng, lat] of points) {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lng < west) west = lng;
    if (lng > east) east = lng;
  }
  if (south >= north || west >= east) return null;
  return { south, west, north, east };
}

/**
 * Shortest distance in kilometres from a point `(lat, lng)` to a line segment `A -> B`
 * using a local equirectangular projection (accurate to <0.5% over route-leg scales).
 */
export function distancePointToSegmentKm(
  lat: number,
  lng: number,
  aLng: number,
  aLat: number,
  bLng: number,
  bLat: number,
): number {
  const meanLatRad = (((aLat + bLat) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.01, Math.cos(meanLatRad));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;

  const px = (lng - aLng) * kmPerDegLng;
  const py = (lat - aLat) * kmPerDegLat;
  const dx = (bLng - aLng) * kmPerDegLng;
  const dy = (bLat - aLat) * kmPerDegLat;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) return haversineKm(lat, lng, aLat, aLng);
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
  const closestLng = aLng + t * (bLng - aLng);
  const closestLat = aLat + t * (bLat - aLat);
  return haversineKm(lat, lng, closestLat, closestLng);
}

/** Shortest distance in kilometres from a point `(lat, lng)` to a polyline (`[lng, lat][]`). */
export function distancePointToPolylineKm(
  lat: number,
  lng: number,
  polyline: readonly [number, number][],
): number {
  if (polyline.length === 0) return Number.POSITIVE_INFINITY;
  if (polyline.length === 1) return haversineKm(lat, lng, polyline[0]![1], polyline[0]![0]);
  let minKm = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const [aLng, aLat] = polyline[i]!;
    const [bLng, bLat] = polyline[i + 1]!;
    const d = distancePointToSegmentKm(lat, lng, aLng, aLat, bLng, bLat);
    if (d < minKm) minKm = d;
  }
  return minKm;
}

/** Computes a bounding box around a route polyline padded by `corridorKm` on every side. */
export function polylineCorridorBBox(
  polyline: readonly [number, number][],
  corridorKm: number,
): BBox | null {
  if (polyline.length < 2) return null;
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const [lng, lat] of polyline) {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lng < west) west = lng;
    if (lng > east) east = lng;
  }
  const midLat = ((south + north) / 2) * (Math.PI / 180);
  const padLat = corridorKm / 111.32;
  const padLng = corridorKm / Math.max(10, 111.32 * Math.cos(midLat));
  return {
    south: Math.max(-89.9, south - padLat),
    north: Math.min(89.9, north + padLat),
    west: Math.max(-179.9, west - padLng),
    east: Math.min(179.9, east + padLng),
  };
}

/**
 * The bbox a map fetch asks for: the viewport grown outward to a fixed grid, so a small pan or a zoom inside the same
 * cells asks for the same area again and reads it from the cache instead of the server.
 */
export function snapBBox(bbox: BBox, cellDegrees: number): BBox {
  const down = (value: number) => Math.floor(value / cellDegrees) * cellDegrees;
  const up = (value: number) => Math.ceil(value / cellDegrees) * cellDegrees;
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    south: round(Math.max(-89.9, down(bbox.south))),
    west: round(Math.max(-179.9, down(bbox.west))),
    north: round(Math.min(89.9, up(bbox.north))),
    east: round(Math.min(179.9, up(bbox.east))),
  };
}

/** Grid cell for cluster fetches at a zoom: about a quarter of a 256-px tile. */
export function clusterCellDegrees(zoom: number): number {
  return 360 / 2 ** Math.max(0, Math.floor(zoom)) / 4;
}

/** Points are only fetched from street zoom up; one cell size keeps their cache across those zooms. */
export const POINTS_CELL_DEGREES = 0.05;
/** Zoomed in (zoom 15+), the box snaps to a fine grid so the server returns every company in the view. */
export const POINTS_FINE_CELL_DEGREES = 0.005;
export const POINTS_FINE_ZOOM = 15;
