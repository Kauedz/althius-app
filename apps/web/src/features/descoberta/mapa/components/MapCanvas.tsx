import { cn, MorphingInfinity } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { GeoJSONSource, Map as MapLibre, MapMouseEvent } from "maplibre-gl";
import { LngLatBounds, Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { BrazilMap, stateCodeOf } from "../../../../components/maps/brazil-map";
import type { ChoroplethBand } from "../geo";
import {
  BRAZIL_BOUNDS,
  buildBrazilStateLabelsGeoJson,
  buildBrazilStatesGeoJson,
  buildCircleGeoJson,
  formatCompactCount,
  stateNameOf,
} from "../geo";
import type { AlthiusMapPalette, MapTheme } from "../map-styles";
import { resolveMapStyle, toneDarkStreetStyle, writeMapLabelsInPortuguese } from "../map-styles";
import type {
  CompanyPointGroup,
  ComputedRoute,
  CorridorCompany,
  DescobertaCompany,
  DescobertaMapBucket,
  DrawnArea,
  MapBaseStyle,
  MapLayerVisibility,
  MapToolMode,
  MapViewport,
  MapZoomTier,
  RadarAnchor,
  RouteStop,
} from "../types";

setWorkerUrl(workerUrl);

export type MapCanvasHandle = {
  zoomIn(): void;
  zoomOut(): void;
  flyTo(longitude: number, latitude: number, zoom?: number): void;
  fitBounds(bounds: [[number, number], [number, number]], padding?: number): void;
  resize(): void;
};

const EMPTY_FC = { type: "FeatureCollection" as const, features: [] };

const SRC = {
  uf: "descoberta-uf",
  ufLabels: "descoberta-uf-labels",
  clusters: "descoberta-clusters",
  points: "descoberta-points",
  radar: "descoberta-radar",
  radarCenter: "descoberta-radar-center",
  route: "descoberta-route",
  routeStops: "descoberta-route-stops",
  corridor: "descoberta-corridor",
  draw: "descoberta-draw",
  drawVertices: "descoberta-draw-vertices",
} as const;

const LYR = {
  ufFill: "descoberta-uf-fill",
  ufLine: "descoberta-uf-line",
  ufLabel: "descoberta-uf-label",
  clusterCircles: "descoberta-cluster-circles",
  clusterLabels: "descoberta-cluster-labels",
  heatmap: "descoberta-heatmap",
  points: "descoberta-point-circles",
  pointCounts: "descoberta-point-counts",
  radarFill: "descoberta-radar-fill",
  radarLine: "descoberta-radar-line",
  radarCenter: "descoberta-radar-center",
  corridorPoints: "descoberta-corridor-points",
  routeCasing: "descoberta-route-casing",
  routeLine: "descoberta-route-line",
  routeStops: "descoberta-route-stops",
  routeStopLabels: "descoberta-route-stop-labels",
  drawFill: "descoberta-draw-fill",
  drawLine: "descoberta-draw-line",
  drawVertices: "descoberta-draw-vertices",
} as const;

function setGeoJsonData(map: MapLibre, sourceId: string, data: unknown): void {
  const source = map.getSource(sourceId) as GeoJSONSource | undefined;
  if (source && typeof source.setData === "function") {
    source.setData(data as Parameters<GeoJSONSource["setData"]>[0]);
  }
}

function setLayerVisible(map: MapLibre, layerId: string, visible: boolean): void {
  if (map.getLayer(layerId)) {
    map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
  }
}

function ensureOverlayLayers(map: MapLibre, palette: AlthiusMapPalette): void {
  const addSourceIfMissing = (id: string) => {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "geojson", data: EMPTY_FC });
    }
  };
  for (const id of Object.values(SRC)) addSourceIfMissing(id);

  // 1. UF choropleth fill + borders + state labels
  if (!map.getLayer(LYR.ufFill)) {
    map.addLayer({
      id: LYR.ufFill,
      type: "fill",
      source: SRC.uf,
      paint: {
        "fill-color": [
          "match",
          ["get", "band"],
          1,
          palette.choroplethRamp[1],
          2,
          palette.choroplethRamp[2],
          3,
          palette.choroplethRamp[3],
          4,
          palette.choroplethRamp[4],
          5,
          palette.choroplethRamp[5],
          palette.choroplethRamp[0],
        ],
        "fill-opacity": ["case", [">", ["get", "count"], 0], 0.78, 0.3],
      },
    });
  }
  if (!map.getLayer(LYR.ufLine)) {
    map.addLayer({
      id: LYR.ufLine,
      type: "line",
      source: SRC.uf,
      paint: {
        "line-color": palette.choroplethStroke,
        "line-width": 1.2,
      },
    });
  }
  if (!map.getLayer(LYR.ufLabel)) {
    map.addLayer({
      id: LYR.ufLabel,
      type: "symbol",
      source: SRC.ufLabels,
      layout: {
        "text-field": ["get", "label"],
        "text-size": 11,
        "text-anchor": "center",
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": palette.foreground,
        "text-halo-color": palette.background,
        "text-halo-width": 1.5,
      },
    });
  }

  // 2. Heatmap (optional toggleable layer)
  if (!map.getLayer(LYR.heatmap)) {
    map.addLayer({
      id: LYR.heatmap,
      type: "heatmap",
      source: SRC.points,
      layout: { visibility: "none" },
      paint: {
        "heatmap-weight": ["min", ["get", "groupSize"], 10],
        "heatmap-intensity": 1.1,
        "heatmap-radius": 24,
        "heatmap-opacity": 0.72,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(247, 5, 79, 0)",
          0.25,
          palette.choroplethRamp[2],
          0.6,
          palette.brandWarm,
          1,
          palette.primary,
        ],
      },
    });
  }

  // 3. Server clusters (WebGL circles + formatted count labels like "88,8 mil")
  if (!map.getLayer(LYR.clusterCircles)) {
    map.addLayer({
      id: LYR.clusterCircles,
      type: "circle",
      source: SRC.clusters,
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["get", "count"],
          1,
          16,
          100,
          21,
          1_000,
          26,
          25_000,
          32,
          100_000,
          38,
        ],
        "circle-color": [
          "step",
          ["get", "count"],
          palette.clusterSmall,
          500,
          palette.clusterMedium,
          10_000,
          palette.clusterLarge,
        ],
        "circle-opacity": 0.9,
        "circle-stroke-width": 3,
        "circle-stroke-color": palette.pointStroke,
        "circle-stroke-opacity": 0.85,
      },
    });
  }
  if (!map.getLayer(LYR.clusterLabels)) {
    map.addLayer({
      id: LYR.clusterLabels,
      type: "symbol",
      source: SRC.clusters,
      layout: {
        "text-field": ["get", "label"],
        "text-size": 11,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": palette.clusterText,
      },
    });
  }

  // 4. Radar circle + center pin
  if (!map.getLayer(LYR.radarFill)) {
    map.addLayer({
      id: LYR.radarFill,
      type: "fill",
      source: SRC.radar,
      paint: {
        "fill-color": palette.radarFill,
        "fill-opacity": 0.13,
      },
    });
  }
  if (!map.getLayer(LYR.radarLine)) {
    map.addLayer({
      id: LYR.radarLine,
      type: "line",
      source: SRC.radar,
      paint: {
        "line-color": palette.radarStroke,
        "line-width": 2,
        "line-dasharray": [3, 2],
      },
    });
  }
  if (!map.getLayer(LYR.radarCenter)) {
    map.addLayer({
      id: LYR.radarCenter,
      type: "circle",
      source: SRC.radarCenter,
      paint: {
        "circle-radius": 7,
        "circle-color": palette.radarStroke,
        "circle-stroke-width": 3,
        "circle-stroke-color": palette.pointStroke,
      },
    });
  }

  // 5. Drawn area polygon
  if (!map.getLayer(LYR.drawFill)) {
    map.addLayer({
      id: LYR.drawFill,
      type: "fill",
      source: SRC.draw,
      paint: {
        "fill-color": palette.drawFill,
        "fill-opacity": 0.14,
      },
    });
  }
  if (!map.getLayer(LYR.drawLine)) {
    map.addLayer({
      id: LYR.drawLine,
      type: "line",
      source: SRC.draw,
      paint: {
        "line-color": palette.drawStroke,
        "line-width": 2,
        "line-dasharray": [4, 2],
      },
    });
  }
  if (!map.getLayer(LYR.drawVertices)) {
    map.addLayer({
      id: LYR.drawVertices,
      type: "circle",
      source: SRC.drawVertices,
      paint: {
        "circle-radius": 5,
        "circle-color": palette.pointStroke,
        "circle-stroke-width": 2,
        "circle-stroke-color": palette.drawStroke,
      },
    });
  }

  // 6. Driving route corridor prospects + route line + numbered stops
  if (!map.getLayer(LYR.corridorPoints)) {
    map.addLayer({
      id: LYR.corridorPoints,
      type: "circle",
      source: SRC.corridor,
      paint: {
        "circle-radius": 6,
        "circle-color": palette.corridorFill,
        "circle-stroke-width": 2,
        "circle-stroke-color": palette.pointStroke,
      },
    });
  }
  if (!map.getLayer(LYR.routeCasing)) {
    map.addLayer({
      id: LYR.routeCasing,
      type: "line",
      source: SRC.route,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": palette.routeCasing,
        "line-width": 7,
        "line-opacity": 0.9,
      },
    });
  }
  if (!map.getLayer(LYR.routeLine)) {
    map.addLayer({
      id: LYR.routeLine,
      type: "line",
      source: SRC.route,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": palette.routeLine,
        "line-width": 4,
      },
    });
  }
  if (!map.getLayer(LYR.routeStops)) {
    map.addLayer({
      id: LYR.routeStops,
      type: "circle",
      source: SRC.routeStops,
      paint: {
        "circle-radius": 11,
        "circle-color": palette.primary,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": palette.pointStroke,
      },
    });
  }
  if (!map.getLayer(LYR.routeStopLabels)) {
    map.addLayer({
      id: LYR.routeStopLabels,
      type: "symbol",
      source: SRC.routeStops,
      layout: {
        "text-field": ["get", "order"],
        "text-size": 11,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": palette.clusterText,
      },
    });
  }

  // 7. Individual / multi-company WebGL points (handles 100k+ points on GPU)
  if (!map.getLayer(LYR.points)) {
    map.addLayer({
      id: LYR.points,
      type: "circle",
      source: SRC.points,
      paint: {
        "circle-radius": ["case", [">", ["get", "groupSize"], 1], 11, 6.5],
        "circle-color": [
          "case",
          [">", ["get", "groupSize"], 1],
          palette.pointMultiFill,
          palette.pointFill,
        ],
        "circle-stroke-width": 2,
        "circle-stroke-color": palette.pointStroke,
      },
    });
  }
  if (!map.getLayer(LYR.pointCounts)) {
    map.addLayer({
      id: LYR.pointCounts,
      type: "symbol",
      source: SRC.points,
      filter: [">", ["get", "groupSize"], 1],
      layout: {
        "text-field": ["to-string", ["get", "groupSize"]],
        "text-size": 10,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": palette.clusterText,
      },
    });
  }
}

export type MapCanvasProps = {
  baseStyle: MapBaseStyle;
  theme: MapTheme;
  palette: AlthiusMapPalette;
  zoomTier: MapZoomTier;
  toolMode: MapToolMode;
  layers: MapLayerVisibility;
  countsByUf: ReadonlyMap<string, number>;
  choroplethBands: readonly ChoroplethBand[];
  clusterBuckets: readonly DescobertaMapBucket[];
  pointGroups: readonly CompanyPointGroup[];
  radarAnchor: RadarAnchor | null;
  radarRadiusKm: number;
  routeStops: readonly RouteStop[];
  computedRoute: ComputedRoute | null;
  corridorCompanies: readonly CorridorCompany[];
  drawnArea: DrawnArea;
  ariaLabel: string;
  onViewportChange: (viewport: MapViewport) => void;
  onStateClick: (uf: string) => void;
  onPointClick: (group: CompanyPointGroup, x: number, y: number) => void;
  onQuickAddToRoute: (company: DescobertaCompany) => void;
  onRadarPlace: (latitude: number, longitude: number) => void;
  onDrawAddVertex: (longitude: number, latitude: number) => void;
  onDrawClose: () => void;
  onClearSelection: () => void;
};

/**
 * WebGL-accelerated MapLibre GL map canvas capable of rendering UF choropleths, server clusters,
 * and 100k+ individual points without DOM-marker bloat. Automatically degrades to `<BrazilMap />`
 * when WebGL2 is unavailable.
 */
export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    baseStyle,
    theme,
    palette,
    zoomTier,
    toolMode,
    layers,
    countsByUf,
    choroplethBands,
    clusterBuckets,
    pointGroups,
    radarAnchor,
    radarRadiusKm,
    routeStops,
    computedRoute,
    corridorCompanies,
    drawnArea,
    ariaLabel,
    onViewportChange,
    onStateClick,
    onPointClick,
    onQuickAddToRoute,
    onRadarPlace,
    onDrawAddVertex,
    onDrawClose,
    onClearSelection,
  },
  ref,
) {
  const { t } = useLingui();
  const containerRef = useRef<HTMLElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);

  // Keep latest props accessible inside MapLibre event listeners without re-binding.
  const latest = useRef({
    baseStyle,
    theme,
    palette,
    zoomTier,
    toolMode,
    pointGroups,
    corridorCompanies,
    onViewportChange,
    onStateClick,
    onPointClick,
    onQuickAddToRoute,
    onRadarPlace,
    onDrawAddVertex,
    onDrawClose,
    onClearSelection,
  });
  latest.current = {
    baseStyle,
    theme,
    palette,
    zoomTier,
    toolMode,
    pointGroups,
    corridorCompanies,
    onViewportChange,
    onStateClick,
    onPointClick,
    onQuickAddToRoute,
    onRadarPlace,
    onDrawAddVertex,
    onDrawClose,
    onClearSelection,
  };

  useImperativeHandle(ref, () => ({
    zoomIn() {
      mapRef.current?.zoomIn({ duration: 220 });
    },
    zoomOut() {
      mapRef.current?.zoomOut({ duration: 220 });
    },
    flyTo(longitude: number, latitude: number, zoom = 12) {
      mapRef.current?.flyTo({ center: [longitude, latitude], zoom, duration: 450 });
    },
    fitBounds(bounds, padding = 48) {
      const box = new LngLatBounds(bounds[0], bounds[1]);
      mapRef.current?.fitBounds(box, { padding, duration: 400 });
    },
    resize() {
      mapRef.current?.resize();
    },
  }));

  // Initialize MapLibre once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let created: MapLibre;
    try {
      created = new MapLibreMap({
        container: el,
        style: resolveMapStyle(latest.current.baseStyle, latest.current.theme),
        bounds: BRAZIL_BOUNDS,
        fitBoundsOptions: { padding: 36 },
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      setUnavailable(true);
      return;
    }

    let styleLoaded = false;
    let tornDown = false;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let resizeObserver: ResizeObserver | undefined;

    const emitViewport = () => {
      if (tornDown) return;
      const bounds = created.getBounds?.();
      const center = created.getCenter?.();
      const zoom = created.getZoom?.();
      if (!bounds || !center || typeof zoom !== "number") return;
      const south = Math.max(-89.9, bounds.getSouth());
      const north = Math.min(89.9, bounds.getNorth());
      const west = Math.max(-179.9, bounds.getWest());
      const east = Math.min(179.9, bounds.getEast());
      if (south < north && west < east) {
        latest.current.onViewportChange({
          bbox: { south, west, north, east },
          zoom,
          center: [center.lng, center.lat],
        });
      }
    };

    const scheduleViewport = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(emitViewport, 200);
    };

    const teardown = () => {
      if (tornDown) return;
      tornDown = true;
      clearTimeout(debounceTimer);
      resizeObserver?.disconnect();
      try {
        created.remove();
      } catch {
        // Ignore cleanup errors when WebGL context was already lost.
      }
      mapRef.current = null;
    };

    const failToFallback = () => {
      teardown();
      setUnavailable(true);
    };

    created.on("style.load", () => {
      styleLoaded = true;
      writeMapLabelsInPortuguese(created);
      if (latest.current.baseStyle === "street" && latest.current.theme === "dark") {
        toneDarkStreetStyle(created);
      }
      ensureOverlayLayers(created, latest.current.palette);
      setStyleRevision((r) => r + 1);
      emitViewport();
    });

    created.on("load", () => {
      styleLoaded = true;
      setLoaded(true);
      emitViewport();
    });

    created.on("moveend", scheduleViewport);

    created.on("dblclick", (event: MapMouseEvent) => {
      if (latest.current.toolMode === "draw") {
        event.preventDefault();
        latest.current.onDrawClose();
      }
    });

    created.on("click", (event: MapMouseEvent) => {
      const state = latest.current;
      if (state.toolMode === "draw") {
        state.onDrawAddVertex(event.lngLat.lng, event.lngLat.lat);
        return;
      }
      if (state.toolMode === "radar") {
        state.onRadarPlace(event.lngLat.lat, event.lngLat.lng);
        return;
      }

      const queryable = [LYR.points, LYR.corridorPoints, LYR.clusterCircles, LYR.ufFill].filter(
        (id) => Boolean(created.getLayer(id)),
      );
      const hits =
        queryable.length > 0 && typeof created.queryRenderedFeatures === "function"
          ? created.queryRenderedFeatures(event.point, { layers: queryable })
          : [];

      const pointHit = hits.find((f) => f.layer.id === LYR.points);
      if (pointHit) {
        const key = String(pointHit.properties?.groupKey ?? "");
        const group = state.pointGroups.find((g) => g.key === key);
        if (group) {
          if (event.originalEvent.shiftKey || state.toolMode === "route") {
            const first = group.companies[0];
            if (first) state.onQuickAddToRoute(first);
          } else {
            state.onPointClick(group, event.point.x, event.point.y);
          }
          return;
        }
      }

      const corridorHit = hits.find((f) => f.layer.id === LYR.corridorPoints);
      if (corridorHit) {
        const cnpj = String(corridorHit.properties?.cnpj ?? "");
        const company = state.corridorCompanies.find((c) => c.cnpj === cnpj);
        if (company) {
          if (event.originalEvent.shiftKey || state.toolMode === "route") {
            state.onQuickAddToRoute(company);
          } else {
            state.onPointClick(
              {
                key: company.cnpj,
                latitude: company.latitude!,
                longitude: company.longitude!,
                companies: [company],
              },
              event.point.x,
              event.point.y,
            );
          }
          return;
        }
      }

      const clusterHit = hits.find((f) => f.layer.id === LYR.clusterCircles);
      if (clusterHit && clusterHit.geometry.type === "Point") {
        const [lng, lat] = clusterHit.geometry.coordinates as [number, number];
        created.easeTo({
          center: [lng, lat],
          zoom: Math.min(14, (created.getZoom?.() ?? 7) + 2.5),
          duration: 360,
        });
        return;
      }

      const ufHit = hits.find((f) => f.layer.id === LYR.ufFill);
      if (ufHit && state.zoomTier === "uf") {
        const code = String(ufHit.properties?.code ?? "");
        if (code) {
          state.onStateClick(code);
          return;
        }
      }

      state.onClearSelection();
    });

    created.on("error", (raw) => {
      const event = raw as unknown as { sourceId?: string; tile?: unknown };
      // A tile or source that fails (even before the style finishes) keeps the map; only a style that
      // never loads falls back to the static Brazil map.
      if (event.sourceId || event.tile) return;
      if (!styleLoaded) failToFallback();
    });

    created.on("webglcontextlost", failToFallback);

    mapRef.current = created;

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (!tornDown && typeof created.resize === "function") {
          created.resize();
        }
      });
      resizeObserver.observe(el);
    }

    return teardown;
  }, []);

  // Swap MapLibre style when baseStyle (street/detailed) or app theme (light/dark) changes.
  const appliedStyleKey = useRef(`${baseStyle}:${theme}`);
  useEffect(() => {
    const nextKey = `${baseStyle}:${theme}`;
    if (appliedStyleKey.current === nextKey) return;
    appliedStyleKey.current = nextKey;
    // A diffed style swap may skip `style.load` and drop our overlay layers; rebuild instead.
    mapRef.current?.setStyle(resolveMapStyle(baseStyle, theme), { diff: false });
  }, [baseStyle, theme]);

  // Sync UF choropleth GeoJSON
  const ufGeoJson = useMemo(
    () => buildBrazilStatesGeoJson(countsByUf, choroplethBands),
    [countsByUf, choroplethBands],
  );
  const ufLabelsGeoJson = useMemo(() => buildBrazilStateLabelsGeoJson(countsByUf), [countsByUf]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    setGeoJsonData(map, SRC.uf, ufGeoJson);
    setGeoJsonData(map, SRC.ufLabels, ufLabelsGeoJson);
  }, [ufGeoJson, ufLabelsGeoJson, styleRevision]);

  // Sync server clusters GeoJSON
  const clustersGeoJson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: clusterBuckets
        .filter(
          (bucket): bucket is DescobertaMapBucket & { latitude: number; longitude: number } =>
            typeof bucket.latitude === "number" && typeof bucket.longitude === "number",
        )
        .map((bucket) => ({
          type: "Feature" as const,
          properties: {
            count: bucket.count,
            label: formatCompactCount(bucket.count),
            city: bucket.city ?? "",
            state: bucket.state ?? "",
          },
          geometry: {
            type: "Point" as const,
            coordinates: [bucket.longitude, bucket.latitude],
          },
        })),
    }),
    [clusterBuckets],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    setGeoJsonData(map, SRC.clusters, clustersGeoJson);
  }, [clustersGeoJson, styleRevision]);

  // Sync grouped company points GeoJSON
  const pointsGeoJson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: pointGroups.map((group) => ({
        type: "Feature" as const,
        properties: {
          groupKey: group.key,
          groupSize: group.companies.length,
          cnpj: group.companies[0]?.cnpj ?? "",
        },
        geometry: {
          type: "Point" as const,
          coordinates: [group.longitude, group.latitude],
        },
      })),
    }),
    [pointGroups],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    setGeoJsonData(map, SRC.points, pointsGeoJson);
  }, [pointsGeoJson, styleRevision]);

  // Sync radar circle + center anchor
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    if (!radarAnchor) {
      setGeoJsonData(map, SRC.radar, EMPTY_FC);
      setGeoJsonData(map, SRC.radarCenter, EMPTY_FC);
      return;
    }
    setGeoJsonData(
      map,
      SRC.radar,
      buildCircleGeoJson(radarAnchor.latitude, radarAnchor.longitude, radarRadiusKm),
    );
    setGeoJsonData(map, SRC.radarCenter, {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [radarAnchor.longitude, radarAnchor.latitude] },
        },
      ],
    });
  }, [radarAnchor, radarRadiusKm, styleRevision]);

  // Sync route line, numbered stops, and corridor companies
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    setGeoJsonData(
      map,
      SRC.route,
      computedRoute && computedRoute.geometry.length >= 2
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {},
                geometry: { type: "LineString", coordinates: computedRoute.geometry },
              },
            ],
          }
        : EMPTY_FC,
    );
    setGeoJsonData(map, SRC.routeStops, {
      type: "FeatureCollection",
      features: routeStops.map((stop, idx) => ({
        type: "Feature",
        properties: { order: String(idx + 1), name: stop.name },
        geometry: { type: "Point", coordinates: [stop.longitude, stop.latitude] },
      })),
    });
    setGeoJsonData(map, SRC.corridor, {
      type: "FeatureCollection",
      features: corridorCompanies
        .filter((c) => c.latitude !== null && c.longitude !== null)
        .map((c) => ({
          type: "Feature",
          properties: { cnpj: c.cnpj, distanceKm: c.distanceToRouteKm },
          geometry: { type: "Point", coordinates: [c.longitude!, c.latitude!] },
        })),
    });
  }, [computedRoute, routeStops, corridorCompanies, styleRevision]);

  // Sync drawn area polygon + vertices
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    const pts = drawnArea.points;
    if (pts.length === 0) {
      setGeoJsonData(map, SRC.draw, EMPTY_FC);
      setGeoJsonData(map, SRC.drawVertices, EMPTY_FC);
      return;
    }
    const drawFeatures: unknown[] = [];
    if (drawnArea.closed && pts.length >= 3) {
      drawFeatures.push({
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [[...pts, pts[0]!]] },
      });
    } else if (pts.length >= 2) {
      drawFeatures.push({
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: pts },
      });
    }
    setGeoJsonData(map, SRC.draw, { type: "FeatureCollection", features: drawFeatures });
    setGeoJsonData(map, SRC.drawVertices, {
      type: "FeatureCollection",
      features: pts.map(([lng, lat], idx) => ({
        type: "Feature",
        properties: { idx },
        geometry: { type: "Point", coordinates: [lng, lat] },
      })),
    });
  }, [drawnArea, styleRevision]);

  // Apply visibility according to active zoom tier and Camadas toggles.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    const showUf = zoomTier === "uf" && layers.choropleth;
    const showClusters = zoomTier === "clusters" && layers.clusters;
    const showPoints = zoomTier === "points" && layers.points;
    const showHeatmap = zoomTier !== "uf" && layers.heatmap;

    setLayerVisible(map, LYR.ufFill, showUf);
    setLayerVisible(map, LYR.ufLine, showUf);
    setLayerVisible(map, LYR.ufLabel, showUf);
    setLayerVisible(map, LYR.clusterCircles, showClusters);
    setLayerVisible(map, LYR.clusterLabels, showClusters);
    setLayerVisible(map, LYR.points, showPoints);
    setLayerVisible(map, LYR.pointCounts, showPoints);
    setLayerVisible(map, LYR.heatmap, showHeatmap);
    setLayerVisible(map, LYR.radarFill, layers.radar);
    setLayerVisible(map, LYR.radarLine, layers.radar);
    setLayerVisible(map, LYR.radarCenter, layers.radar);
    setLayerVisible(map, LYR.routeCasing, layers.route);
    setLayerVisible(map, LYR.routeLine, layers.route);
    setLayerVisible(map, LYR.routeStops, layers.route);
    setLayerVisible(map, LYR.routeStopLabels, layers.route);
    setLayerVisible(map, LYR.corridorPoints, layers.corridor);
    setLayerVisible(map, LYR.drawFill, layers.drawnArea);
    setLayerVisible(map, LYR.drawLine, layers.drawnArea);
    setLayerVisible(map, LYR.drawVertices, layers.drawnArea);
  }, [zoomTier, layers, styleRevision]);

  const cursorClass =
    toolMode === "radar" || toolMode === "draw" ? "cursor-crosshair" : "cursor-grab";

  if (unavailable) {
    const markers = [...countsByUf.entries()]
      .map(([code, count]) => {
        const state = stateCodeOf(code);
        if (!state || count <= 0) return null;
        return {
          state,
          count,
          label: `${stateNameOf(state)}: ${formatCompactCount(count)}`,
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);

    return (
      <div
        data-testid="map-webgl-fallback"
        className="flex size-full items-center justify-center bg-muted/20 p-6"
      >
        <BrazilMap
          markers={markers}
          onSelect={(uf) => {
            if (uf) onStateClick(uf);
          }}
          label={ariaLabel}
          className="max-h-full w-full max-w-2xl"
        />
      </div>
    );
  }

  return (
    <div className="relative size-full">
      <section
        ref={containerRef}
        aria-label={ariaLabel}
        data-testid="descoberta-map-canvas"
        className={cn("size-full overflow-hidden", cursorClass)}
      />
      {loaded ? null : (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-muted/30 text-muted-foreground">
          <MorphingInfinity aria-label={t`Loading map`} className="size-24" />
        </div>
      )}
    </div>
  );
});
