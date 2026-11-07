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

/** One company on the map, at its exact point. */
export type StreetPin = { id: string; latitude: number; longitude: number; label: string };

/** The pin under the pointer, with where it sits in the map's own box, so a card can be placed beside it. */
export type StreetPinHover = { id: string; x: number; y: number };

// The library finds its worker next to its own file, which the bundler moves; this points it at the
// worker file the app serves, from its own origin.
setWorkerUrl(workerUrl);

/** OpenFreeMap's street styles: free, with no key, built on OpenStreetMap. */
const STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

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
  const [unavailable, setUnavailable] = useState(false);
  const handlers = useRef({ onPinHover, onPinClick });
  handlers.current = { onPinHover, onPinClick };

  // The map is made once; the style follows the app's appearance.
  useEffect(() => {
    if (!box.current) return;
    let created: MapLibre;
    try {
      created = new MapLibre({
        container: box.current,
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
    created.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    // Each style, the first and one swapped in for the dark or light appearance, is written in Portuguese.
    created.on("style.load", () => writeInPortuguese(created));
    map.current = created;
    return () => {
      for (const marker of markers.current.values()) marker.remove();
      markers.current.clear();
      created.remove();
      map.current = null;
    };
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
        <div className="flex size-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
          {fallback}
        </div>
      ) : null}
    </section>
  );
}
