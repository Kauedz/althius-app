import type { ExpressionSpecification, Map as MapLibre, StyleSpecification } from "maplibre-gl";
import { MAP_HOST } from "../../../components/maps/map-host";
import type { MapBaseStyle } from "./types";

export type MapTheme = "light" | "dark";

/** OpenFreeMap key-free vector styles (same open tile host used across Althius). */
export const STREET_STYLE_URLS: Record<MapTheme, string> = {
  light: `${MAP_HOST}/styles/positron`,
  dark: `${MAP_HOST}/styles/dark`,
};

/**
 * Key-free satellite raster style (Esri World Imagery public tiles + subtle reference labels).
 * No API key or paid account required.
 */
export const SATELLITE_STYLE_SPEC: StyleSpecification = {
  version: 8,
  name: "Althius Satellite",
  glyphs: `${MAP_HOST}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    "esri-world-imagery": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: "Tiles &copy; Esri",
    },
    "carto-labels": {
      type: "raster",
      tiles: [
        "https://a.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png",
        "https://b.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "&copy; CARTO &copy; OpenStreetMap",
    },
  },
  layers: [
    {
      id: "satellite-imagery",
      type: "raster",
      source: "esri-world-imagery",
      minzoom: 0,
      maxzoom: 22,
    },
    {
      id: "satellite-labels",
      type: "raster",
      source: "carto-labels",
      minzoom: 3,
      maxzoom: 22,
      paint: { "raster-opacity": 0.9 },
    },
  ],
};

export function resolveMapStyle(
  baseStyle: MapBaseStyle,
  theme: MapTheme,
): string | StyleSpecification {
  if (baseStyle === "satellite") return SATELLITE_STYLE_SPEC;
  return STREET_STYLE_URLS[theme];
}

const PORTUGUESE_NAME: ExpressionSpecification = ["coalesce", ["get", "name:pt"], ["get", "name"]];

/** Rewrites vector map labels to Portuguese where available. */
export function writeMapLabelsInPortuguese(map: MapLibre): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    if (layer.type !== "symbol") continue;
    const field = map.getLayoutProperty(layer.id, "text-field");
    if (field && JSON.stringify(field).includes('"name')) {
      map.setLayoutProperty(layer.id, "text-field", PORTUGUESE_NAME);
    }
  }
}

type PaintProperty = Parameters<MapLibre["setPaintProperty"]>[1];

const DARK_BASE_TONES: ReadonlyArray<readonly [string, PaintProperty, string]> = [
  ["background", "background-color", "#1a1a1d"],
  ["water", "fill-color", "#111114"],
  ["waterway", "line-color", "#111114"],
  ["landuse_residential", "fill-color", "#202024"],
  ["landcover_wood", "fill-color", "#222623"],
  ["landuse_park", "fill-color", "#222623"],
  ["building", "fill-color", "#2a2a2f"],
  ["highway_path", "line-color", "#3e3e45"],
  ["highway_minor", "line-color", "#43434a"],
  ["highway_major_casing", "line-color", "#17171a"],
  ["highway_major_inner", "line-color", "#52525b"],
  ["highway_motorway_inner", "line-color", "#63636e"],
  ["boundary_state", "line-color", "#52525b"],
  ["boundary_country_z0-4", "line-color", "#63636e"],
  ["boundary_country_z5-", "line-color", "#63636e"],
];

/** Lifts OpenFreeMap dark tones slightly so Brazilian highways, states, and city labels stay crisp. */
export function toneDarkStreetStyle(map: MapLibre): void {
  for (const [layer, property, color] of DARK_BASE_TONES) {
    if (map.getLayer(layer)) {
      map.setPaintProperty(layer, property, color);
    }
  }
}

/**
 * Resolved Althius brand palette for MapLibre WebGL paint expressions (which require literal CSS
 * color strings rather than `var(--...)` references). Values are read from `@althius/ui-tokens`
 * CSS custom properties on `:root` at runtime with safe token fallbacks.
 */
export type AlthiusMapPalette = {
  primary: string;
  brandWarm: string;
  foreground: string;
  background: string;
  panel: string;
  border: string;
  muted: string;
  success: string;
  /** 6-stop choropleth ramp: band 0 (empty) + bands 1..5 (Althius rose/crimson progression). */
  choroplethRamp: readonly [string, string, string, string, string, string];
  choroplethStroke: string;
  clusterSmall: string;
  clusterMedium: string;
  clusterLarge: string;
  clusterText: string;
  pointFill: string;
  pointMultiFill: string;
  pointStroke: string;
  radarFill: string;
  radarStroke: string;
  routeLine: string;
  routeCasing: string;
  corridorFill: string;
  drawFill: string;
  drawStroke: string;
};

function cssToken(name: string, fallback: string): string {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function resolveAlthiusMapPalette(theme: MapTheme): AlthiusMapPalette {
  const isDark = theme === "dark";
  const primary = cssToken("--primary", "#f7054f");
  const brandWarm = cssToken("--brand-warm", "#fd6d1f");
  const foreground = cssToken("--foreground", isDark ? "#f4f4f4" : "#131313");
  const background = cssToken("--background", isDark ? "#131313" : "#f4f4f4");
  const panel = cssToken("--panel", isDark ? "#212121" : "#ffffff");
  const border = cssToken("--border", isDark ? "#353535" : "#e2e2e2");
  const muted = cssToken("--muted", isDark ? "#212121" : "#ececec");
  const success = cssToken("--success", isDark ? "#3fa878" : "#2e7d5b");

  return {
    primary,
    brandWarm,
    foreground,
    background,
    panel,
    border,
    muted,
    success,
    choroplethRamp: isDark
      ? ["#26262a", "#4a1b2b", "#7a1438", "#b10d45", "#de074c", primary]
      : ["#e9e9ec", "#fcd2df", "#f99bb9", "#f76391", "#f62e6c", primary],
    choroplethStroke: isDark ? "#404048" : "#ffffff",
    clusterSmall: brandWarm,
    clusterMedium: primary,
    clusterLarge: isDark ? "#ff3d7a" : "#b8033b",
    clusterText: "#ffffff",
    pointFill: primary,
    pointMultiFill: brandWarm,
    pointStroke: isDark ? "#131313" : "#ffffff",
    radarFill: primary,
    radarStroke: primary,
    routeLine: primary,
    routeCasing: isDark ? "#131313" : "#ffffff",
    corridorFill: brandWarm,
    drawFill: primary,
    drawStroke: primary,
  };
}
