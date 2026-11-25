import { cn } from "@althius/ui-web";
import type { ExpressionSpecification } from "maplibre-gl";
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MAP_HOST } from "./map-host";

/** One company on the map, at its exact point. */
export type StreetPin = { id: string; latitude: number; longitude: number; label: string };

/** The pin under the pointer, with where it sits in the map's own box, so a card can be placed beside it. */
export type StreetPinHover = { id: string; x: number; y: number };

// The library finds its worker next to its own file, which the bundler moves; this points it at the
// worker file the app serves, from its own origin.
setWorkerUrl(workerUrl);

/** OpenFreeMap's street styles. */
const STYLES = {
  light: `${MAP_HOST}/styles/positron`,
  dark: `${MAP_HOST}/styles/dark`,
} as const;

const LAND = "#222225";
const WATER = "#141416";
const PARK = "#2a2c2a";
const ROAD = "#4a4a50";
const ROAD_MAJOR = "#5a5a61";
const ROAD_CASING = "#1a1a1c";
const NAME = "#c4c4ca";
const NAME_HALO = "#18181a";

/**
 * OpenFreeMap's dark style is almost black on black: land, water, streets and names sit a few shades apart, so
 * little can be seen. Once it loads, its layers are lifted to a readable set of greys that stay dark. A layer the style
 * no longer has is skipped.
 */
type PaintProperty = Parameters<MapLibre["setPaintProperty"]>[1];

const DARK_TONES: ReadonlyArray<readonly [layer: string, property: PaintProperty, color: string]> =
  [
    ["background", "background-color", LAND],
    ["water", "fill-color", WATER],
    ["waterway", "line-color", WATER],
    ["landuse_residential", "fill-color", "#262628"],
    ["landcover_wood", "fill-color", PARK],
    ["landuse_park", "fill-color", PARK],
    ["building", "fill-color", "#303034"],
    ["highway_path", "line-color", ROAD],
    ["highway_minor", "line-color", ROAD],
    ["highway_major_casing", "line-color", ROAD_CASING],
    ["highway_major_inner", "line-color", ROAD_MAJOR],
    ["highway_major_subtle", "line-color", ROAD],
    ["highway_motorway_casing", "line-color", ROAD_CASING],
    ["highway_motorway_inner", "line-color", "#6c6c74"],
    ["highway_motorway_subtle", "line-color", ROAD],
    ["railway", "line-color", ROAD],
    ["railway_minor", "line-color", ROAD],
    ["railway_transit", "line-color", ROAD],
    ["boundary_state", "line-color", "#5f5f66"],
    ["boundary_country_z0-4", "line-color", "#6a6a72"],
    ["boundary_country_z5-", "line-color", "#6a6a72"],
    ["water_name", "text-color", "#8f949c"],
    ["water_name", "text-halo-color", NAME_HALO],
    ["highway_name_other", "text-color", "#9d9da4"],
    ["highway_name_other", "text-halo-color", NAME_HALO],
    ["highway_name_motorway", "text-color", "#b2b2b9"],
    ...[
      "place_other",
      "place_suburb",
      "place_village",
      "place_town",
      "place_city",
      "place_city_large",
      "place_state",
      "place_country_other",
      "place_country_minor",
      "place_country_major",
    ].flatMap((layer) => [
      [layer, "text-color", NAME] as const,
      [layer, "text-halo-color", NAME_HALO] as const,
    ]),
  ];

function toneDark(map: MapLibre) {
  for (const [layer, property, color] of DARK_TONES) {
    if (map.getLayer(layer)) map.setPaintProperty(layer, property, color);
  }
}

/** Brazil, from the far west to the far east and from the south to the north. */
const BRAZIL: [[number, number], [number, number]] = [
  [-74.1, -33.9],
  [-34.7, 5.4],
];

type Theme = keyof typeof STYLES;

function documentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** The app's light or dark appearance, followed as it changes. */
function useDocumentTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(documentTheme);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(documentTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}

/** How close the map comes to the company opened: its street and the blocks around it. */
const FOCUS_ZOOM = 15;

/** A label's Portuguese name alone, or its local name where it has none. */
const PORTUGUESE_NAME: ExpressionSpecification = ["coalesce", ["get", "name:pt"], ["get", "name"]];

/**
 * Writes every place, country, ocean and street by its Portuguese name alone. The street styles write them in English,
 * with the local script on a second line; road numbers are left as they are.
 */
function writeInPortuguese(map: MapLibre) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== "symbol") continue;
    const field = map.getLayoutProperty(layer.id, "text-field");
    if (field && JSON.stringify(field).includes('"name')) {
      map.setLayoutProperty(layer.id, "text-field", PORTUGUESE_NAME);
    }
  }
}

/** Frames every pin, leaving `inset` free on the left, or Brazil when there is none. */
function frame(map: MapLibre, pins: StreetPin[], inset: number) {
  const padding = { top: 48, bottom: 48, right: 48, left: 48 + inset };
  if (pins.length === 0) {
    map.fitBounds(BRAZIL, { padding, duration: 0 });
    return;
  }
  const bounds = new LngLatBounds();
  for (const pin of pins) bounds.extend([pin.longitude, pin.latitude]);
  map.fitBounds(bounds, { padding, maxZoom: FOCUS_ZOOM, duration: 400 });
}

/**
 * A thin pin: a small head on a hairline stem, its tip on the point. The map moves the button with a CSS transform,
 * so only the drawing inside it grows when the pin is active: scaling the button would scale that offset too and
 * throw the pin across the map.
 */
function pinElement(pin: StreetPin): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.setAttribute("aria-label", pin.label);
  element.dataset.pin = pin.id;
  element.className = "group cursor-pointer outline-none data-[active=true]:z-10";
  const drawing = document.createElement("span");
  drawing.className =
    "flex origin-bottom flex-col items-center transition-transform duration-150 group-focus-visible:scale-125 group-data-[active=true]:scale-125";
  const head = document.createElement("span");
  head.className =
    "block size-3 rounded-full border-2 border-background bg-primary shadow-sm group-data-[active=true]:bg-foreground";
  const stem = document.createElement("span");
  stem.className = "block h-2.5 w-px bg-primary group-data-[active=true]:bg-foreground";
  drawing.append(head, stem);
  element.append(drawing);
  return element;
}

/**
 * A street map with a thin pin on each company's exact point. The map frames the pins whenever they change, leaving
 * `inset` free on the left for a panel floating over it, and frames Brazil when there is none. A pin under the pointer
 * is reported with its place in the map, a pin clicked is opened, and the `active` one stands out. The map flies to
 * the `focus` pin, the company opened, and frames them all again once it is closed. A browser that
 * cannot draw the map (it needs WebGL2) gets `fallback` in its place, and the rest of the screen goes on working.
 */
export function StreetMap({
  pins,
  active,
  focus,
  label,
  inset = 0,
  onPinHover,
  onPinClick,
  fallback,
  className,
}: {
  pins: StreetPin[];
  active?: string | undefined;
  /** The pin to fly to, such as the company opened. */
  focus?: string | undefined;
  label: string;
  /** Room kept free on the left, in pixels, when framing the pins. */
  inset?: number;
  onPinHover?: (hover: StreetPinHover | undefined) => void;
  onPinClick?: (id: string) => void;
  /** Shown instead of the map when the browser cannot draw it. */
  fallback?: ReactNode;
  className?: string;
}) {
  const box = useRef<HTMLElement>(null);
  const map = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const theme = useDocumentTheme();
  const themeNow = useRef(theme);
  themeNow.current = theme;
  const [unavailable, setUnavailable] = useState(false);
  const handlers = useRef({ onPinHover, onPinClick });
  handlers.current = { onPinHover, onPinClick };

  // The map is made once; the style follows the app's appearance.
  useEffect(() => {
    const containerEl = box.current;
    if (!containerEl) return;
    let created: MapLibre;
    try {
      created = new MapLibre({
        container: containerEl,
        style: STYLES[theme],
        bounds: BRAZIL,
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
    let observer: ResizeObserver | undefined;
    const teardown = () => {
      if (tornDown) return;
      tornDown = true;
      observer?.disconnect();
      for (const marker of markers.current.values()) marker.remove();
      markers.current.clear();
      try {
        created.remove();
      } catch {
        // Ignore cleanup errors when WebGL/style failed to initialize or already tore down.
      }
      map.current = null;
    };
    const failToFallback = () => {
      teardown();
      setUnavailable(true);
    };
    created.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    // Each style, the first and one swapped in for the dark or light appearance, is written in Portuguese, and the dark
    // one is lifted so it can be read.
    created.on("style.load", () => {
      styleLoaded = true;
      writeInPortuguese(created);
      if (themeNow.current === "dark") toneDark(created);
    });
    created.on("load", () => {
      styleLoaded = true;
    });
    created.on("error", () => {
      // If the remote style/tiles fail before the map ever loads, fall back instead of leaving a blank canvas.
      if (!styleLoaded) failToFallback();
    });
    created.on("webglcontextlost", failToFallback);
    map.current = created;

    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        if (!tornDown && typeof created.resize === "function") {
          created.resize();
        }
      });
      observer.observe(containerEl);
    }

    return teardown;
  }, []);

  const applied = useRef(theme);
  useEffect(() => {
    if (applied.current === theme) return;
    applied.current = theme;
    map.current?.setStyle(STYLES[theme]);
  }, [theme]);

  // The pins are compared by what they hold, so a new list of the same pins does not move the map.
  const signature = pins.map((pin) => `${pin.id}:${pin.latitude},${pin.longitude}`).join("|");

  // Pins are added, moved and taken away as the companies change; the map then frames them.
  useEffect(() => {
    const current = map.current;
    if (!current) return;
    const kept = new Set(pins.map((pin) => pin.id));
    for (const [id, marker] of markers.current) {
      if (!kept.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    for (const pin of pins) {
      const existing = markers.current.get(pin.id);
      if (existing) {
        existing.setLngLat([pin.longitude, pin.latitude]);
        continue;
      }
      const element = pinElement(pin);
      const marker = new Marker({ element, anchor: "bottom" })
        .setLngLat([pin.longitude, pin.latitude])
        .addTo(current);
      element.addEventListener("mouseenter", () => {
        const point = current.project([pin.longitude, pin.latitude]);
        handlers.current.onPinHover?.({ id: pin.id, x: point.x, y: point.y });
      });
      element.addEventListener("mouseleave", () => handlers.current.onPinHover?.(undefined));
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        handlers.current.onPinClick?.(pin.id);
      });
      markers.current.set(pin.id, marker);
    }
    frame(current, pins, inset);
  }, [signature, inset]);

  // The company opened is flown to, in the room beside the panel; closing it frames every pin again.
  const focused = useRef<string | undefined>(undefined);
  useEffect(() => {
    const current = map.current;
    if (!current) return;
    const pin = pins.find((item) => item.id === focus);
    if (pin) {
      current.flyTo({
        center: [pin.longitude, pin.latitude],
        zoom: FOCUS_ZOOM,
        padding: { top: 0, right: 0, bottom: 0, left: inset },
      });
    } else if (focused.current) {
      frame(current, pins, inset);
    }
    focused.current = pin?.id;
  }, [focus]);

  useEffect(() => {
    for (const [id, marker] of markers.current) {
      marker.getElement().dataset.active = String(id === active);
    }
  }, [active, signature]);

  return (
    <section ref={box} aria-label={label} className={cn("size-full overflow-hidden", className)}>
      {unavailable ? (
        typeof fallback === "string" ? (
          <div className="flex size-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            {fallback}
          </div>
        ) : (
          <div className="size-full">{fallback}</div>
        )
      ) : null}
    </section>
  );
}
