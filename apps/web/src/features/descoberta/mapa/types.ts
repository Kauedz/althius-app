import type {
  BBox,
  CompanyBaseFilter,
  DescobertaAddToListInput as DescobertaAddToListInputSchema,
  DescobertaAddToListOutput as DescobertaAddToListOutputSchema,
  DescobertaCompany,
  DescobertaCorridorInput as DescobertaCorridorInputSchema,
  DescobertaCorridorOutput as DescobertaCorridorOutputSchema,
  DescobertaGeoCoverageOutput as DescobertaGeoCoverageOutputSchema,
  DescobertaListQuotaOutput as DescobertaListQuotaOutputSchema,
  DescobertaMapAggregatesInput as DescobertaMapAggregatesInputSchema,
  DescobertaMapAggregatesOutput as DescobertaMapAggregatesOutputSchema,
  DescobertaMapBucketSchema,
  DescobertaMapPointsInput as DescobertaMapPointsInputSchema,
  DescobertaMapPointsOutput as DescobertaMapPointsOutputSchema,
  DescobertaRadarInput as DescobertaRadarInputSchema,
  DescobertaRadarOutput as DescobertaRadarOutputSchema,
  GeoPrecision,
} from "@althius/contracts";
import type * as z from "zod";
import type { DiscoveryFilters } from "../../../lib/discovery/filters";

export type { BBox, CompanyBaseFilter, DescobertaCompany, GeoPrecision };

export type DescobertaMapAggregatesInput = z.input<typeof DescobertaMapAggregatesInputSchema>;
export type DescobertaMapAggregatesOutput = z.infer<typeof DescobertaMapAggregatesOutputSchema>;
export type DescobertaMapPointsInput = z.input<typeof DescobertaMapPointsInputSchema>;
export type DescobertaMapPointsOutput = z.infer<typeof DescobertaMapPointsOutputSchema>;
export type DescobertaRadarInput = z.input<typeof DescobertaRadarInputSchema>;
export type DescobertaRadarOutput = z.infer<typeof DescobertaRadarOutputSchema>;
export type DescobertaGeoCoverageOutput = z.infer<typeof DescobertaGeoCoverageOutputSchema>;

export type DescobertaMapBucket = z.infer<typeof DescobertaMapBucketSchema>;
export type DescobertaCorridorInput = z.input<typeof DescobertaCorridorInputSchema>;
export type DescobertaCorridorOutput = z.infer<typeof DescobertaCorridorOutputSchema>;
export type DescobertaAddToListInput = z.input<typeof DescobertaAddToListInputSchema>;
export type DescobertaAddToListOutput = z.infer<typeof DescobertaAddToListOutputSchema>;
export type DescobertaListQuotaOutput = z.infer<typeof DescobertaListQuotaOutputSchema>;

/** Base map style, both OpenStreetMap data from OpenFreeMap. "street" is the light/dark map; "detailed" shows buildings and more roads. */
export type MapBaseStyle = "street" | "detailed";

/** Zoom-driven data resolution tier: Brazil UF choropleth -> server clusters -> individual points. */
export type MapZoomTier = "uf" | "clusters" | "points";

/** Active interactive mode triggered from the right-side control rail. */
export type MapToolMode = "pan" | "radar" | "route" | "draw";

/** Visibility toggles exposed in the "Camadas" popover. */
export type MapLayerVisibility = {
  choropleth: boolean;
  clusters: boolean;
  points: boolean;
  heatmap: boolean;
  radar: boolean;
  route: boolean;
  corridor: boolean;
  drawnArea: boolean;
};

export const DEFAULT_LAYER_VISIBILITY: MapLayerVisibility = {
  choropleth: true,
  clusters: true,
  points: true,
  heatmap: false,
  radar: true,
  route: true,
  corridor: true,
  drawnArea: true,
};

/** One coordinate point where one or more companies sit (common with CEP centroids or commercial towers). */
export type CompanyPointGroup = {
  key: string;
  latitude: number;
  longitude: number;
  companies: DescobertaCompany[];
};

/** Selected point popover position in pixels relative to the map container. */
export type SelectedPointPopover = {
  group: CompanyPointGroup;
  x: number;
  y: number;
};

/** Radar selection centered at an arbitrary map click or the user's current position. */
export type RadarAnchor = {
  latitude: number;
  longitude: number;
  label?: string;
};

/** One stop in the visit route planner (max 20 stops). */
export type RouteStop = {
  id: string;
  cnpj: string;
  name: string;
  tradeName?: string | null;
  address?: string | null;
  city?: string;
  state?: string;
  latitude: number;
  longitude: number;
};

export type RouteLeg = {
  distanceMeters: number;
  durationSeconds: number;
};

export type ComputedRoute = {
  /** Ordered `[longitude, latitude]` coordinates along the driving geometry. */
  geometry: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
  legs: RouteLeg[];
  source: "osrm" | "straight-line";
};

/** Company located within the driving corridor (1–2 km) of the active route. */
export type CorridorCompany = DescobertaCompany & {
  distanceToRouteKm: number;
};

/** User-drawn polygon on the map ("Desenhar área"). */
export type DrawnArea = {
  /** Vertices in `[longitude, latitude]` order. */
  points: [number, number][];
  closed: boolean;
  bbox: BBox | null;
};

/** The workspace's monthly Descoberta list quota, used to cap "Adicionar N à lista" in Radar. */
export type MapCreditSummary = {
  available: number;
  monthlyAllowance: number;
  resetsAt?: string;
  /** Still loading or unavailable: nothing can be added yet. */
  loading?: boolean;
};

/** Current map viewport reported by MapLibre after pan/zoom settles. */
export type MapViewport = {
  bbox: BBox;
  zoom: number;
  center: [number, number];
};

/** Typed backend adapter for Descoberta map procedures (`docs/descoberta-api.md`). */
export interface DescobertaMapAdapter {
  mapAggregates(
    input: DescobertaMapAggregatesInput,
    signal?: AbortSignal,
  ): Promise<DescobertaMapAggregatesOutput>;
  mapPoints(
    input: DescobertaMapPointsInput,
    signal?: AbortSignal,
  ): Promise<DescobertaMapPointsOutput>;
  radar(input: DescobertaRadarInput, signal?: AbortSignal): Promise<DescobertaRadarOutput>;
  geoCoverage(signal?: AbortSignal): Promise<DescobertaGeoCoverageOutput>;
  corridor(input: DescobertaCorridorInput, signal?: AbortSignal): Promise<DescobertaCorridorOutput>;
  listQuota(signal?: AbortSignal): Promise<DescobertaListQuotaOutput>;
  addToList(input: DescobertaAddToListInput): Promise<DescobertaAddToListOutput>;
}

/** Limits the company-base API accepts on list filters. */
export const DESCOBERTA_FILTER_LIMITS = { cnaes: 25, cities: 30, districts: 20 } as const;

/**
 * Converts the existing `DiscoveryFilters` UI state into the backend `CompanyBaseFilter` shape
 * consumed by `descoberta.mapAggregates`, `descoberta.mapPoints`, and `descoberta.radar`.
 */
export function discoveryFiltersToCompanyBaseFilter(filters: DiscoveryFilters): CompanyBaseFilter {
  const out: CompanyBaseFilter = {};
  const trimmedQuery = filters.query.trim();
  if (trimmedQuery) out.query = trimmedQuery.slice(0, 300);
  if (filters.cnaes.length > 0) {
    out.cnaes = filters.cnaes.slice(0, DESCOBERTA_FILTER_LIMITS.cnaes);
    if (filters.cnaeScope === "primary") out.cnaeScope = "primary";
  }
  if (filters.state) out.states = [filters.state.toUpperCase()];
  if (filters.cities.length > 0)
    out.cities = filters.cities.slice(0, DESCOBERTA_FILTER_LIMITS.cities);
  if (filters.districts.length > 0) {
    out.districts = filters.districts.slice(0, DESCOBERTA_FILTER_LIMITS.districts);
  }
  if (filters.excludeCities.length > 0) out.excludeCities = filters.excludeCities;
  if (filters.excludeDistricts.length > 0) out.excludeDistricts = filters.excludeDistricts;
  if (filters.legalNatureKind) out.legalNatureKind = filters.legalNatureKind;
  if (filters.branch) out.branch = filters.branch;
  if (filters.branchCountMin !== undefined) out.branchCountMin = filters.branchCountMin;
  if (filters.branchCountMax !== undefined) out.branchCountMax = filters.branchCountMax;
  if (filters.openedFrom) out.openedFrom = filters.openedFrom;
  if (filters.openedTo) out.openedTo = filters.openedTo;
  if (filters.capitalMin !== undefined) out.capitalMin = filters.capitalMin;
  if (filters.capitalMax !== undefined) out.capitalMax = filters.capitalMax;
  if (filters.sizes.length > 0) out.sizes = filters.sizes;
  if (filters.simples === "yes") out.simples = true;
  else if (filters.simples === "no") out.simples = false;
  if (filters.mei === "yes") out.mei = true;
  else if (filters.mei === "no") out.mei = false;
  if (filters.partnerName.trim().length >= 2) out.partnerName = filters.partnerName.trim();
  if (filters.partnerCountMin !== undefined) out.partnerCountMin = filters.partnerCountMin;
  if (filters.partnerCountMax !== undefined) out.partnerCountMax = filters.partnerCountMax;
  if (filters.foreignPartner === "yes") out.foreignPartner = true;
  else if (filters.foreignPartner === "no") out.foreignPartner = false;
  if (filters.employeesMin !== undefined) out.employeesMin = filters.employeesMin;
  if (filters.employeesMax !== undefined) out.employeesMax = filters.employeesMax;
  if (filters.simplesAnnex.length > 0) out.simplesAnnex = filters.simplesAnnex;
  if (filters.hasDebt === "yes") out.hasDebt = true;
  else if (filters.hasDebt === "no") out.hasDebt = false;
  if (filters.debtKind) out.debtKind = filters.debtKind;
  if (filters.hasWebsite) out.hasWebsite = true;
  if (filters.hasPhone) out.hasPhone = true;
  // importer / exporter are not sent: the official source was discontinued and they always return no rows.
  const radiusCnpj = filters.radiusFromCnpj.replace(/\D/g, "");
  if (radiusCnpj.length === 14) out.radiusFromCnpj = radiusCnpj;
  if (filters.radiusKm !== undefined && filters.radiusKm > 0) out.radiusKm = filters.radiusKm;

  if (filters.identifiers.trim()) {
    const cnpjs: string[] = [];
    const names: string[] = [];
    for (const raw of filters.identifiers.split(/[\n,;]+/)) {
      const token = raw.trim();
      if (!token) continue;
      const digits = token.replace(/\D/g, "");
      if (digits.length === 8 || digits.length === 14) cnpjs.push(digits);
      else if (token.length >= 2) names.push(token.slice(0, 120));
    }
    if (cnpjs.length > 0) out.cnpjs = cnpjs.slice(0, 200);
    if (names.length > 0) out.names = names.slice(0, 50);
  }

  return out;
}
