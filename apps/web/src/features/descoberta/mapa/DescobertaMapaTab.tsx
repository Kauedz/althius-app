import { Button, cn, Spinner, toast } from "@althius/ui-web";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preconnectMapHost } from "../../../components/maps/map-host";
import { rpc, selectedSpaceId } from "../../../lib/rpc";
import { AnalysisSummaryCard } from "./components/AnalysisSummaryCard";
import { ChoroplethLegend } from "./components/ChoroplethLegend";
import type { MapCanvasHandle } from "./components/MapCanvas";
import { MapCanvas } from "./components/MapCanvas";
import { MapRightControls } from "./components/MapRightControls";
import { PointPopover } from "./components/PointPopover";
import { RadarPanel } from "./components/RadarPanel";
import { RoutePanel } from "./components/RoutePanel";
import { defaultDescobertaMapAdapter } from "./data-adapter";
import {
  BRAZIL_DEFAULT_BBOX,
  clusterCellDegrees,
  computeChoroplethBands,
  groupCompaniesByCoordinate,
  POINTS_CELL_DEGREES,
  POINTS_FINE_CELL_DEGREES,
  POINTS_FINE_ZOOM,
  pointInPolygon,
  polygonBBox,
  snapBBox,
  stateCenterLngLat,
  zoomTierFor,
} from "./geo";
import type { MapTheme } from "./map-styles";
import { resolveAlthiusMapPalette } from "./map-styles";
import {
  companyToRouteStop,
  DEFAULT_CORRIDOR_KM,
  fetchRoute,
  MAX_ROUTE_STOPS,
  reorderRouteStops,
  simplifyPath,
} from "./routing";
import type {
  CompanyBaseFilter,
  CompanyPointGroup,
  DescobertaCompany,
  DescobertaMapAdapter,
  DrawnArea,
  MapBaseStyle,
  MapCreditSummary,
  MapLayerVisibility,
  MapToolMode,
  MapViewport,
  RadarAnchor,
  RouteStop,
  SelectedPointPopover,
} from "./types";
import { DEFAULT_LAYER_VISIBILITY } from "./types";

function readDocumentTheme(): MapTheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function useDocumentMapTheme(): MapTheme {
  const [theme, setTheme] = useState<MapTheme>(readDocumentTheme);
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setTheme(readDocumentTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}

/** Pins per view: the server caps a box at this and says when it holds more. */
const MAP_POINTS_LIMIT = 500;
/** From this zoom a box that holds more than the cap still shows its capped pins instead of clusters. */
const PINS_ANYWAY_ZOOM = 14;

const EMPTY_DRAWN_AREA: DrawnArea = { points: [], closed: false, bbox: null };

export type DescobertaMapaTabProps = {
  /** Active Descoberta filters shared with the list/filters rail. */
  filters?: CompanyBaseFilter;
  /** Optional custom adapter (defaults to live oRPC `descoberta.*` procedures). */
  adapter?: DescobertaMapAdapter;
  /** Optional list-quota override; defaults to `descoberta.listQuota`. */
  credits?: MapCreditSummary;
  /** Optional OSRM routing base URL (falls back to public OSRM only in dev). */
  osrmUrl?: string;
  /** Opens a company profile / ficha when clicked from a pin popover, radar, or corridor list. */
  onOpenCompany?: (company: DescobertaCompany) => void;
  /**
   * Custom handler for Radar "Adicionar N às Minhas Contas". When omitted, the server adds the nearest `limit`
   * companies in the radius not yet in Minhas Contas through `descoberta.addToList`, enforcing the monthly quota.
   */
  onAddRadarToList?: (input: {
    companies: DescobertaCompany[];
    limit: number;
    totalInRadius: number;
    anchor: RadarAnchor;
    radiusKm: number;
  }) => Promise<void> | void;
  /** Adds one company from a pin popover to Minhas Contas. Hidden when omitted. */
  onAddCompanyToAccounts?: (company: DescobertaCompany) => void;
  /** Custom handler for the credit-limit Upgrade CTA. Defaults to opening billing portal/checkout. */
  onUpgrade?: () => void;
  /** Notifies parent when the user picks a state on the choropleth or summary card. */
  onSelectState?: (uf: string) => void;
  className?: string;
};

/**
 * Full-featured Driva-style Descoberta Map tab built on key-free MapLibre GL + WebGL layers,
 * wired to `descoberta.mapAggregates`, `descoberta.mapPoints`, `descoberta.radar`, and
 * `descoberta.geoCoverage`.
 */
export function DescobertaMapaTab({
  filters = {},
  adapter: adapterProp,
  credits: creditsProp,
  osrmUrl,
  onOpenCompany,
  onAddRadarToList,
  onAddCompanyToAccounts,
  onUpgrade,
  onSelectState,
  className,
}: DescobertaMapaTabProps) {
  const { t } = useLingui();
  const spaceKey = selectedSpaceId() ?? "default";
  const theme = useDocumentMapTheme();
  const palette = useMemo(() => resolveAlthiusMapPalette(theme), [theme]);
  const adapter = useMemo(() => adapterProp ?? defaultDescobertaMapAdapter(), [adapterProp]);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<MapCanvasHandle>(null);

  // Preconnect OpenFreeMap host as soon as the map tab mounts.
  useEffect(() => {
    preconnectMapHost();
  }, []);

  const [baseStyle, setBaseStyle] = useState<MapBaseStyle>("street");
  const [toolMode, setToolMode] = useState<MapToolMode>("pan");
  const [layers, setLayers] = useState<MapLayerVisibility>(DEFAULT_LAYER_VISIBILITY);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [locating, setLocating] = useState(false);

  const [viewport, setViewport] = useState<MapViewport>({
    bbox: BRAZIL_DEFAULT_BBOX,
    zoom: 4,
    center: [-51.9, -14.2],
  });

  // Popover state ("N empresas neste ponto" / single company card)
  const [pointSelection, setPointSelection] = useState<SelectedPointPopover | null>(null);

  // Radar state
  const [radarOpen, setRadarOpen] = useState(false);
  const [radarAnchor, setRadarAnchor] = useState<RadarAnchor | null>(null);
  const [radarRadiusKm, setRadarRadiusKm] = useState(5);
  const [addingRadar, setAddingRadar] = useState(false);

  // Route planner state (up to 20 stops + 1–2 km driving corridor)
  const [routeOpen, setRouteOpen] = useState(false);
  const [routeStops, setRouteStops] = useState<RouteStop[]>([]);
  const [corridorKm, setCorridorKm] = useState<number>(DEFAULT_CORRIDOR_KM);

  // Drawn polygon area state
  const [drawnArea, setDrawnArea] = useState<DrawnArea>(EMPTY_DRAWN_AREA);

  // Stable filter key for TanStack Query caching.
  const filtersKey = useMemo(() => JSON.stringify(filters), [filters]);
  const stableFilters = useMemo<CompanyBaseFilter>(() => filters, [filtersKey]);

  // 1. Monthly Descoberta list quota (for Radar "Você tem X empresas para adicionar este mês")
  const listQuotaQuery = useQuery({
    queryKey: ["descoberta", "listQuota", spaceKey],
    queryFn: ({ signal }) => adapter.listQuota(signal),
    enabled: !creditsProp,
    staleTime: 30_000,
  });

  const credits: MapCreditSummary = useMemo(() => {
    if (creditsProp) return creditsProp;
    if (listQuotaQuery.data) {
      return {
        available: listQuotaQuery.data.remaining,
        monthlyAllowance: listQuotaQuery.data.monthlyQuota,
        resetsAt: listQuotaQuery.data.resetsAt,
      };
    }
    // Loading or failed: never assume a balance the server has not confirmed.
    return { available: 0, monthlyAllowance: 0, loading: true };
  }, [creditsProp, listQuotaQuery.data]);

  // 2. Geo coverage (called once, cached)
  const geoCoverageQuery = useQuery({
    queryKey: ["descoberta", "geoCoverage", spaceKey],
    queryFn: ({ signal }) => adapter.geoCoverage(signal),
    staleTime: 10 * 60_000,
    retry: false,
  });

  // 3. UF aggregates (always loaded for Brazil choropleth + Resumos das Análises)
  const ufAggregatesQuery = useQuery({
    queryKey: ["descoberta", "mapAggregates", "uf", spaceKey, filtersKey],
    queryFn: ({ signal }) => adapter.mapAggregates({ filters: stableFilters, level: "uf" }, signal),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const ufBuckets = ufAggregatesQuery.data?.buckets ?? [];
  const countsByUf = useMemo(() => {
    const map = new Map<string, number>();
    for (const bucket of ufBuckets) {
      if (bucket.state) map.set(bucket.state.toUpperCase(), bucket.count);
    }
    return map;
  }, [ufBuckets]);

  const maxUfCount = useMemo(
    () => ufBuckets.reduce((max, b) => Math.max(max, b.count), 0),
    [ufBuckets],
  );
  const choroplethBands = useMemo(() => computeChoroplethBands(maxUfCount), [maxUfCount]);

  // Determine raw zoom tier before checking point truncation.
  const rawZoomTier = zoomTierFor(viewport.zoom, false);

  // 4. Individual points (loaded at street/city zoom OR when a drawn polygon is closed)
  // Snapped to a grid: small pans and zooms within the same cells reuse the cached answer.
  const snappedPointsBBox = useMemo(
    () =>
      snapBBox(
        viewport.bbox,
        viewport.zoom >= POINTS_FINE_ZOOM ? POINTS_FINE_CELL_DEGREES : POINTS_CELL_DEGREES,
      ),
    [viewport.bbox, viewport.zoom],
  );
  const activePointsBBox = drawnArea.closed && drawnArea.bbox ? drawnArea.bbox : snappedPointsBBox;
  // When a bbox came back truncated, do not ask again for 2,000 points on every pan at that zoom:
  // stay on clusters until the user zooms in further (or the filters change).
  const [truncatedAt, setTruncatedAt] = useState<{ zoom: number; filtersKey: string } | null>(null);
  const waitingForZoom =
    truncatedAt !== null &&
    truncatedAt.filtersKey === filtersKey &&
    viewport.zoom < truncatedAt.zoom + 1 &&
    !drawnArea.closed;
  // Close in, a capped sample of pins beats clusters even when the box holds more than the cap.
  const pinsAnyway = viewport.zoom >= PINS_ANYWAY_ZOOM;
  const shouldFetchPoints =
    (rawZoomTier === "points" && (!waitingForZoom || pinsAnyway)) ||
    (drawnArea.closed && Boolean(drawnArea.bbox));

  const mapPointsQuery = useQuery({
    queryKey: [
      "descoberta",
      "mapPoints",
      spaceKey,
      filtersKey,
      activePointsBBox.south.toFixed(3),
      activePointsBBox.west.toFixed(3),
      activePointsBBox.north.toFixed(3),
      activePointsBBox.east.toFixed(3),
    ],
    queryFn: ({ signal }) =>
      adapter.mapPoints(
        { filters: stableFilters, bbox: activePointsBBox, limit: MAP_POINTS_LIMIT },
        signal,
      ),
    enabled: shouldFetchPoints,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const lastPointsTruncated = mapPointsQuery.data?.truncated === true;
  useEffect(() => {
    if (!shouldFetchPoints || mapPointsQuery.isPlaceholderData || mapPointsQuery.isFetching) return;
    if (lastPointsTruncated && !drawnArea.closed) {
      setTruncatedAt({ zoom: viewport.zoom, filtersKey });
    } else if (!lastPointsTruncated) {
      setTruncatedAt(null);
    }
    // Only when a fresh result lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapPointsQuery.dataUpdatedAt]);

  const pointsTruncated =
    (lastPointsTruncated || waitingForZoom) && !drawnArea.closed && !pinsAnyway;
  const drawnAreaTruncated = drawnArea.closed && lastPointsTruncated;
  const zoomTier = zoomTierFor(viewport.zoom, pointsTruncated);

  // 5. Server clusters (grid buckets by bbox+zoom; also acts as fallback when mapPoints is truncated)
  const shouldFetchClusters = zoomTier === "clusters";
  const roundedZoom = Math.max(2, Math.min(16, Math.round(viewport.zoom)));
  // Municipality bubbles read better than coarse grid cells until about zoom 9.
  const clusterLevel: "municipality" | "grid" = viewport.zoom < 9 ? "municipality" : "grid";
  const gridZoom = Math.max(2, Math.min(16, roundedZoom + 2));

  const clusterBBox = useMemo(
    () => snapBBox(viewport.bbox, clusterCellDegrees(viewport.zoom)),
    [viewport.bbox, viewport.zoom],
  );
  const clusterAggregatesQuery = useQuery({
    queryKey: [
      "descoberta",
      "mapAggregates",
      clusterLevel,
      spaceKey,
      filtersKey,
      clusterLevel === "grid" ? gridZoom : 0,
      clusterBBox.south,
      clusterBBox.west,
      clusterBBox.north,
      clusterBBox.east,
    ],
    queryFn: ({ signal }) =>
      adapter.mapAggregates(
        clusterLevel === "grid"
          ? { filters: stableFilters, level: "grid", bbox: clusterBBox, zoom: gridZoom }
          : { filters: stableFilters, level: "municipality", bbox: clusterBBox },
        signal,
      ),
    enabled: shouldFetchClusters,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  // Apply drawn polygon clipping when an area is closed.
  const visibleCompanies = useMemo(() => {
    const items = mapPointsQuery.data?.items ?? [];
    if (drawnArea.closed && drawnArea.points.length >= 3) {
      return items.filter(
        (c) =>
          c.latitude !== null &&
          c.longitude !== null &&
          pointInPolygon(c.longitude, c.latitude, drawnArea.points),
      );
    }
    return items;
  }, [mapPointsQuery.data?.items, drawnArea]);

  const pointGroups = useMemo(
    () => groupCompaniesByCoordinate(visibleCompanies),
    [visibleCompanies],
  );

  // 6. Radar query
  const radarQuery = useQuery({
    queryKey: [
      "descoberta",
      "radar",
      spaceKey,
      filtersKey,
      radarAnchor?.latitude.toFixed(5) ?? "none",
      radarAnchor?.longitude.toFixed(5) ?? "none",
      radarRadiusKm,
    ],
    queryFn: ({ signal }) =>
      adapter.radar(
        {
          filters: stableFilters,
          latitude: radarAnchor!.latitude,
          longitude: radarAnchor!.longitude,
          radiusKm: radarRadiusKm,
          limit: 50,
        },
        signal,
      ),
    enabled: radarAnchor !== null,
    placeholderData: keepPreviousData,
  });

  // 7. Route geometry (OSRM in dev or configured URL, graceful straight-line fallback)
  const routeStopsKey = useMemo(
    () =>
      routeStops.map((s) => `${s.id}:${s.latitude.toFixed(5)},${s.longitude.toFixed(5)}`).join("|"),
    [routeStops],
  );
  const routeQuery = useQuery({
    queryKey: ["descoberta", "route", routeStopsKey, osrmUrl ?? ""],
    queryFn: ({ signal }) => fetchRoute(routeStops, { osrmBaseUrl: osrmUrl, signal }),
    enabled: routeStops.length >= 2,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const computedRoute = routeStops.length >= 2 ? (routeQuery.data ?? null) : null;

  // 8. Corridor prospects along the driving route (1–2 km), measured on the server.
  const routeCnpjs = useMemo(() => new Set(routeStops.map((s) => s.cnpj)), [routeStops]);
  const corridorPath = useMemo(
    () => (computedRoute ? simplifyPath(computedRoute.geometry, 4_000) : null),
    [computedRoute],
  );
  const corridorPathKey = useMemo(
    () =>
      corridorPath
        ? `${corridorPath.length}:${corridorPath[0]?.join(",")}:${corridorPath[corridorPath.length - 1]?.join(",")}:${routeStopsKey}`
        : "none",
    [corridorPath, routeStopsKey],
  );

  const corridorQuery = useQuery({
    queryKey: ["descoberta", "corridor", spaceKey, filtersKey, corridorPathKey, corridorKm],
    queryFn: ({ signal }) =>
      adapter.corridor(
        { filters: stableFilters, path: corridorPath!, corridorKm, limit: 200 },
        signal,
      ),
    enabled: Boolean(corridorPath) && routeStops.length >= 2 && layers.corridor,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const corridorCompanies = useMemo(
    () =>
      (corridorQuery.data?.items ?? [])
        .filter((company) => !routeCnpjs.has(company.cnpj))
        .slice(0, 60),
    [corridorQuery.data?.items, routeCnpjs],
  );
  const corridorTruncated = corridorQuery.data?.truncated === true;

  // Sync native Fullscreen API changes back to state.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onFsChange = () => {
      const active = document.fullscreenElement === rootRef.current;
      setIsFullscreen(active);
      canvasRef.current?.resize();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Esc cancels draw mode, popover, or fallback fullscreen cleanly.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (toolMode === "draw") {
        setToolMode("pan");
        setDrawnArea(EMPTY_DRAWN_AREA);
      } else if (pointSelection) {
        setPointSelection(null);
      } else if (isFullscreen) {
        if (typeof document !== "undefined" && document.fullscreenElement) {
          void document.exitFullscreen?.();
        }
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toolMode, pointSelection, isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    const node = rootRef.current;
    if (!isFullscreen) {
      if (node && typeof node.requestFullscreen === "function") {
        void node.requestFullscreen().catch(() => {
          setIsFullscreen(true);
        });
      } else {
        setIsFullscreen(true);
      }
    } else {
      if (typeof document !== "undefined" && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      setIsFullscreen(false);
    }
    setTimeout(() => canvasRef.current?.resize(), 60);
  }, [isFullscreen]);

  const handleLocateMe = useCallback(
    (anchorRadar = false) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        toast.error(t`Geolocation is not available in this browser.`);
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          setLocating(false);
          canvasRef.current?.flyTo(longitude, latitude, 13);
          if (anchorRadar || radarOpen) {
            setRadarOpen(true);
            setRouteOpen(false);
            setRadarAnchor({ latitude, longitude, label: t`My location` });
          }
        },
        () => {
          setLocating(false);
          toast.error(t`Could not get your location.`);
        },
        { enableHighAccuracy: true, timeout: 10_000 },
      );
    },
    [radarOpen, t],
  );

  const handleSelectState = useCallback(
    (uf: string) => {
      const center = stateCenterLngLat(uf);
      if (center) {
        canvasRef.current?.flyTo(center[0], center[1], 6.8);
      }
      onSelectState?.(uf);
    },
    [onSelectState],
  );

  const handleAddToRoute = useCallback(
    (company: DescobertaCompany) => {
      const stop = companyToRouteStop(company);
      if (!stop) return;
      setRouteStops((prev) => {
        if (prev.some((s) => s.cnpj === stop.cnpj)) return prev;
        if (prev.length >= MAX_ROUTE_STOPS) {
          toast.error(t`Limit of ${MAX_ROUTE_STOPS} stops reached on the route.`);
          return prev;
        }
        return [...prev, stop];
      });
      setRouteOpen(true);
      setRadarOpen(false);
    },
    [t],
  );

  const handleOpenRadarAt = useCallback(
    (latitude: number, longitude: number, label?: string) => {
      setPointSelection(null);
      setRouteOpen(false);
      setRadarOpen(true);
      setToolMode("radar");
      setRadarAnchor({ latitude, longitude, ...(label ? { label } : {}) });
      canvasRef.current?.flyTo(longitude, latitude, Math.max(viewport.zoom, 12));
    },
    [viewport.zoom],
  );

  const handleUpgrade = useCallback(async () => {
    if (onUpgrade) {
      onUpgrade();
      return;
    }
    try {
      const { url } = await rpc.billing.portal();
      window.location.assign(url);
    } catch {
      try {
        const { url } = await rpc.billing.checkout();
        window.location.assign(url);
      } catch {
        toast.error(t`Could not open the plan right now.`);
      }
    }
  }, [onUpgrade, t]);

  const handleAddRadarToList = useCallback(
    async (countToAdd: number) => {
      if (!radarAnchor || !radarQuery.data || countToAdd <= 0 || credits.loading) return;
      const cappedLimit = Math.min(countToAdd, Math.max(0, Math.floor(credits.available)));
      if (cappedLimit <= 0) return;

      setAddingRadar(true);
      try {
        if (onAddRadarToList) {
          await onAddRadarToList({
            companies: radarQuery.data.nearest.slice(0, cappedLimit),
            limit: cappedLimit,
            totalInRadius: radarQuery.data.count,
            anchor: radarAnchor,
            radiusKm: radarRadiusKm,
          });
        } else {
          const result = await adapter.addToList({
            source: {
              kind: "radar",
              latitude: radarAnchor.latitude,
              longitude: radarAnchor.longitude,
              radiusKm: radarRadiusKm,
              filters: stableFilters,
            },
            max: cappedLimit,
          });
          const requested = result.requested;
          const added = result.added;
          if (added === requested) {
            toast.success(
              t`${plural(added, { one: "# company added to My Accounts.", other: "# companies added to My Accounts." })}`,
            );
          } else {
            toast.warning(
              t`${added} of ${requested} added to My Accounts. The rest were already there, were excluded or went over the monthly quota.`,
            );
          }
        }
      } catch {
        toast.error(t`Error adding companies to My Accounts.`);
      } finally {
        setAddingRadar(false);
        void listQuotaQuery.refetch();
      }
    },
    [
      adapter,
      credits.available,
      credits.loading,
      listQuotaQuery,
      onAddRadarToList,
      radarAnchor,
      radarQuery.data,
      radarRadiusKm,
      stableFilters,
      t,
    ],
  );

  const handleDrawAddVertex = useCallback((longitude: number, latitude: number) => {
    setDrawnArea((prev) => {
      if (prev.closed) {
        return { points: [[longitude, latitude]], closed: false, bbox: null };
      }
      return { ...prev, points: [...prev.points, [longitude, latitude]] };
    });
  }, []);

  const handleDrawClose = useCallback(() => {
    setDrawnArea((prev) => {
      // A double-click first lands as two clicks on the same spot: drop those repeated vertices.
      const points = prev.points.filter((point, index, all) => {
        const before = all[index - 1];
        return (
          !before || Math.abs(before[0] - point[0]) > 1e-6 || Math.abs(before[1] - point[1]) > 1e-6
        );
      });
      if (points.length < 3) return { ...prev, points };
      return { points, closed: true, bbox: polygonBBox(points) };
    });
    setToolMode("pan");
  }, []);

  const isFetching =
    ufAggregatesQuery.isFetching || clusterAggregatesQuery.isFetching || mapPointsQuery.isFetching;

  return (
    <div
      ref={rootRef}
      data-testid="descoberta-mapa-tab"
      data-fullscreen={isFullscreen ? "true" : "false"}
      className={cn(
        "relative flex size-full min-h-[24rem] overflow-hidden bg-muted/30 lg:min-h-0",
        isFullscreen ? "fixed inset-0 z-50 rounded-none" : "rounded-[14px]",
        className,
      )}
    >
      <MapCanvas
        ref={canvasRef}
        baseStyle={baseStyle}
        theme={theme}
        palette={palette}
        zoomTier={zoomTier}
        toolMode={toolMode}
        layers={layers}
        countsByUf={countsByUf}
        choroplethBands={choroplethBands}
        clusterBuckets={clusterAggregatesQuery.data?.buckets ?? []}
        pointGroups={pointGroups}
        radarAnchor={radarAnchor}
        radarRadiusKm={radarRadiusKm}
        routeStops={routeStops}
        computedRoute={computedRoute}
        corridorCompanies={corridorCompanies}
        drawnArea={drawnArea}
        ariaLabel={t`Company discovery map`}
        onViewportChange={(next) => {
          setViewport(next);
          // The popover is pinned to a screen point; once the map moves it would point at the wrong place.
          setPointSelection(null);
        }}
        onStateClick={handleSelectState}
        onPointClick={(group: CompanyPointGroup, x: number, y: number) =>
          setPointSelection({ group, x, y })
        }
        onQuickAddToRoute={handleAddToRoute}
        onRadarPlace={(lat, lng) => {
          setRadarAnchor({ latitude: lat, longitude: lng });
          setRadarOpen(true);
          setRouteOpen(false);
        }}
        onDrawAddVertex={handleDrawAddVertex}
        onDrawClose={handleDrawClose}
        onClearSelection={() => setPointSelection(null)}
      />

      {/* Top-left: "Resumos das Análises" */}
      <div className="pointer-events-none absolute top-3 bottom-3 left-3 z-20 flex flex-col items-start gap-2">
        <AnalysisSummaryCard
          ufBuckets={ufBuckets}
          filters={stableFilters}
          visibleCompanies={visibleCompanies}
          drawnAreaCount={drawnArea.closed ? visibleCompanies.length : null}
          drawnAreaTruncated={drawnAreaTruncated}
          geoCoverage={geoCoverageQuery.data ?? null}
          loading={ufAggregatesQuery.isPending}
          onSelectState={handleSelectState}
          onClearDrawnArea={() => setDrawnArea(EMPTY_DRAWN_AREA)}
        />
      </div>

      {/* Top-center contextual status / tool mode bar (only shown when active) */}
      <div className="pointer-events-none absolute top-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {isFetching ? (
          <div
            role="status"
            className="menu-surface inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1 text-xs text-foreground"
          >
            <Spinner className="size-3" aria-hidden="true" />
            <Trans>Updating map…</Trans>
          </div>
        ) : null}

        {toolMode === "draw" ? (
          <div className="menu-surface pointer-events-auto flex items-center gap-2 rounded-full border border-primary/40 px-3 py-1.5 text-xs text-foreground">
            <span>
              <Trans>Click to mark the area's vertices</Trans>
            </span>
            {drawnArea.points.length >= 3 ? (
              <Button
                type="button"
                size="xs"
                className="h-6 rounded-full px-2.5 text-xs"
                onClick={handleDrawClose}
              >
                <Check className="size-3" />
                <Trans>Close area</Trans>
              </Button>
            ) : null}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="size-6 rounded-full"
              aria-label={t`Cancel drawing`}
              onClick={() => {
                setToolMode("pan");
                setDrawnArea(EMPTY_DRAWN_AREA);
              }}
            >
              <X className="size-3" />
            </Button>
          </div>
        ) : null}

        {toolMode === "radar" && !radarAnchor ? (
          <div className="menu-surface pointer-events-auto flex items-center gap-2 rounded-full border border-primary/40 px-3 py-1.5 text-xs text-foreground">
            <span>
              <Trans>Click a point on the map to turn on the Radar</Trans>
            </span>
          </div>
        ) : null}
      </div>

      {/* Bottom-right (or bottom-center when a right drawer is open): UF Choropleth legend */}
      {zoomTier === "uf" && layers.choropleth ? (
        <div
          className={cn(
            "pointer-events-none absolute bottom-3 z-20",
            radarOpen || routeOpen ? "left-1/2 -translate-x-1/2" : "right-16",
          )}
        >
          <ChoroplethLegend bands={choroplethBands} palette={palette} />
        </div>
      ) : null}

      {/* Right side: active Radar/Route drawer beside the right control rail */}
      <div className="pointer-events-none absolute top-3 right-3 bottom-3 z-20 flex items-start gap-2.5">
        {radarOpen ? (
          <RadarPanel
            anchor={radarAnchor}
            radiusKm={radarRadiusKm}
            onRadiusChange={setRadarRadiusKm}
            data={radarQuery.data}
            loading={radarQuery.isFetching}
            error={radarQuery.isError}
            credits={credits}
            adding={addingRadar}
            routeCnpjs={routeCnpjs}
            routeFull={routeStops.length >= MAX_ROUTE_STOPS}
            onUseMyLocation={() => handleLocateMe(true)}
            locating={locating}
            onAddToList={(count) => void handleAddRadarToList(count)}
            onUpgrade={() => void handleUpgrade()}
            onOpenCompany={onOpenCompany}
            onAddToRoute={handleAddToRoute}
            onClose={() => {
              setRadarOpen(false);
              if (toolMode === "radar") setToolMode("pan");
            }}
          />
        ) : null}

        {routeOpen ? (
          <RoutePanel
            stops={routeStops}
            route={computedRoute}
            routeLoading={routeQuery.isFetching}
            corridorKm={corridorKm}
            onCorridorKmChange={setCorridorKm}
            corridorCompanies={corridorCompanies}
            corridorLoading={corridorQuery.isFetching}
            corridorTruncated={corridorTruncated}
            onReorder={(from, to) => setRouteStops((prev) => reorderRouteStops(prev, from, to))}
            onRemoveStop={(id) => setRouteStops((prev) => prev.filter((s) => s.id !== id))}
            onClearStops={() => setRouteStops([])}
            onAddCorridorCompany={handleAddToRoute}
            onOpenCompany={onOpenCompany}
            onFocusStop={(stop) => canvasRef.current?.flyTo(stop.longitude, stop.latitude, 15)}
            onClose={() => {
              setRouteOpen(false);
              if (toolMode === "route") setToolMode("pan");
            }}
          />
        ) : null}

        <MapRightControls
          baseStyle={baseStyle}
          onToggleBaseStyle={() =>
            setBaseStyle((prev) => (prev === "street" ? "detailed" : "street"))
          }
          onZoomIn={() => canvasRef.current?.zoomIn()}
          onZoomOut={() => canvasRef.current?.zoomOut()}
          onLocateMe={() => handleLocateMe(false)}
          locating={locating}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          toolMode={toolMode}
          onSelectToolMode={(next) => {
            setToolMode(next);
            if (next === "draw") {
              setPointSelection(null);
              setDrawnArea(EMPTY_DRAWN_AREA);
            }
          }}
          routeStopsCount={routeStops.length}
          layers={layers}
          onChangeLayers={setLayers}
          radarOpen={radarOpen}
          routeOpen={routeOpen}
          onToggleRadarPanel={() => {
            setRadarOpen((open) => {
              const next = !open;
              if (next) {
                setRouteOpen(false);
                setToolMode("radar");
              } else if (toolMode === "radar") {
                setToolMode("pan");
              }
              return next;
            });
          }}
          onToggleRoutePanel={() => {
            setRouteOpen((open) => {
              const next = !open;
              if (next) {
                setRadarOpen(false);
                setToolMode("route");
              } else if (toolMode === "route") {
                setToolMode("pan");
              }
              return next;
            });
          }}
        />
      </div>

      {/* Point popover ("N empresas neste ponto" or single company detail) */}
      {pointSelection ? (
        <PointPopover
          selection={pointSelection}
          routeCnpjs={routeCnpjs}
          routeFull={routeStops.length >= MAX_ROUTE_STOPS}
          onClose={() => setPointSelection(null)}
          onOpenCompany={onOpenCompany}
          {...(onAddCompanyToAccounts ? { onAddToAccounts: onAddCompanyToAccounts } : {})}
          onAddToRoute={handleAddToRoute}
          onOpenRadarHere={handleOpenRadarAt}
        />
      ) : null}
    </div>
  );
}
