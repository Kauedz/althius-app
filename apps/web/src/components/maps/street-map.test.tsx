// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the map library, which needs WebGL: it records what the map was asked to do. */
const fake = vi.hoisted(() => {
  type Point = [number, number];
  const maps: FakeMap[] = [];
  const gpu = { missing: false };
  class FakeMap {
    container: HTMLElement;
    options: Record<string, unknown>;
    styles: string[] = [];
    framed: { points: Point[] | "brazil"; left: number }[] = [];
    handlers = new Map<string, () => void>();
    /** The labels of a street style as OpenFreeMap writes them: English, then the local script. */
    layout = new Map<string, unknown>([
      [
        "place_country",
        [
          "case",
          ["has", "name:nonlatin"],
          ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]],
          ["coalesce", ["get", "name_en"], ["get", "name"]],
        ],
      ],
      ["water_name", ["coalesce", ["get", "name_en"], ["get", "name"]]],
      ["highway_shield", ["to-string", ["get", "ref"]]],
    ]);
    constructor(options: { container: HTMLElement; style: string }) {
      if (gpu.missing) throw new Error("WebGL2 is required to display this map.");
      this.container = options.container;
      this.options = options;
      this.styles.push(options.style);
      maps.push(this);
    }
    on(event: string, handler: () => void) {
      this.handlers.set(event, handler);
    }
    getStyle() {
      return {
        layers: [
          { id: "background", type: "background" },
          ...[...this.layout.keys()].map((id) => ({ id, type: "symbol" })),
        ],
      };
    }
    /** The paint a style's layers were given: what the map was asked to colour, by layer and property. */
    paint = new Map<string, string>();
    /** The layers of the dark style that this stand-in holds besides the labels. */
    known = new Set(["background", "water", "place_city", "highway_major_inner"]);
    getLayer(id: string) {
      return this.known.has(id) || this.layout.has(id) ? { id } : undefined;
    }
    setPaintProperty(id: string, name: string, value: string) {
      this.paint.set(`${id}/${name}`, value);
    }
    getLayoutProperty(id: string) {
      return this.layout.get(id);
    }
    setLayoutProperty(id: string, _name: string, value: unknown) {
      this.layout.set(id, value);
    }
    addControl() {}
    remove() {}
    resizes = 0;
    resize() {
      this.resizes += 1;
    }
    setStyle(style: string) {
      this.styles.push(style);
    }
    fitBounds(bounds: { points?: Point[] }, options: { padding: { left: number } }) {
      this.framed.push({ points: bounds.points ?? "brazil", left: options.padding.left });
    }
    flights: { center: Point; zoom: number; left: number }[] = [];
    flyTo(options: { center: Point; zoom: number; padding: { left: number } }) {
      this.flights.push({ center: options.center, zoom: options.zoom, left: options.padding.left });
    }
    project([longitude, latitude]: Point) {
      return { x: Math.round(longitude), y: Math.round(-latitude) };
    }
  }
  class Marker {
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
    }
    setLngLat(point: Point) {
      this.element.dataset.point = point.join(",");
      return this;
    }
    addTo(map: FakeMap) {
      map.container.append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
    getElement() {
      return this.element;
    }
  }
  class LngLatBounds {
    points: Point[] = [];
    extend(point: Point) {
      this.points.push(point);
      return this;
    }
  }
  class NavigationControl {}
  const workers: string[] = [];
  const setWorkerUrl = (url: string) => workers.push(url);
  return {
    maps,
    gpu,
    workers,
    module: { Map: FakeMap, Marker, LngLatBounds, NavigationControl, setWorkerUrl },
  };
});
vi.mock("maplibre-gl", () => fake.module);

import { StreetMap, type StreetPin } from "./street-map";

const pins: StreetPin[] = [
  { id: "a", latitude: -22.9064, longitude: -47.0616, label: "Construtora Alfa" },
  { id: "b", latitude: -23.5, longitude: -46.6, label: "Beta Obras" },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fake.maps.length = 0;
  fake.gpu.missing = false;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.theme;
});

const pin = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`);

describe("the street map", () => {
  it("loads the map library's worker from its own file, which the app serves", () => {
    expect(fake.workers).toHaveLength(1);
    expect(fake.workers[0]).toMatch(/maplibre-gl-worker\.mjs/);
  });

  it("puts a thin pin on each company's exact point, named for it", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    expect(pin("Construtora Alfa")?.dataset.point).toBe("-47.0616,-22.9064");
    expect(pin("Beta Obras")?.firstElementChild?.children).toHaveLength(2);
    expect(container.querySelector('section[aria-label="Map"]')).not.toBeNull();
  });

  it("frames the pins, leaving room on the left for the panel over it", async () => {
    await act(async () => root.render(<StreetMap pins={pins} inset={384} label="Map" />));
    expect(fake.maps[0]?.framed.at(-1)).toEqual({
      points: [
        [-47.0616, -22.9064],
        [-46.6, -23.5],
      ],
      left: 432,
    });
  });

  it("frames Brazil when there is no pin, and takes pins away when the companies go", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    await act(async () => root.render(<StreetMap pins={[]} label="Map" />));
    expect(fake.maps[0]?.framed.at(-1)?.points).toBe("brazil");
    expect(pin("Construtora Alfa")).toBeNull();
  });

  it("does not move the map when the same pins come again", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    await act(async () => root.render(<StreetMap pins={[...pins]} label="Map" />));
    expect(fake.maps[0]?.framed).toHaveLength(1);
  });

  it("says which pin is under the pointer, where it is, and which was clicked", async () => {
    const onPinHover = vi.fn();
    const onPinClick = vi.fn();
    await act(async () =>
      root.render(
        <StreetMap pins={pins} label="Map" onPinHover={onPinHover} onPinClick={onPinClick} />,
      ),
    );
    pin("Construtora Alfa")?.dispatchEvent(new MouseEvent("mouseenter"));
    expect(onPinHover).toHaveBeenLastCalledWith({ id: "a", x: -47, y: 23 });
    pin("Construtora Alfa")?.dispatchEvent(new MouseEvent("mouseleave"));
    expect(onPinHover).toHaveBeenLastCalledWith(undefined);
    pin("Beta Obras")?.click();
    expect(onPinClick).toHaveBeenCalledWith("b");
  });

  it("shows a fallback when the remote map style fails before its first load", async () => {
    await act(async () =>
      root.render(<StreetMap pins={pins} label="Map" fallback="Map unavailable" />),
    );
    act(() => fake.maps[0]?.handlers.get("error")?.());
    expect(container.textContent).toBe("Map unavailable");
  });

  it("keeps the MapLibre map interactive after tile errors once the style has loaded", async () => {
    await act(async () =>
      root.render(<StreetMap pins={pins} label="Map" fallback="Map unavailable" />),
    );
    act(() => fake.maps[0]?.handlers.get("style.load")?.());
    act(() => fake.maps[0]?.handlers.get("load")?.());
    act(() => fake.maps[0]?.handlers.get("error")?.());
    expect(container.textContent).toBe("");
    expect(pin("Construtora Alfa")?.dataset.point).toBe("-47.0616,-22.9064");
  });

  it("grows only the drawing of the active pin, never the element the map moves, so the pin stays put", async () => {
    await act(async () => root.render(<StreetMap pins={pins} active="b" label="Map" />));
    const moved = pin("Beta Obras");
    // The map places this element with a CSS transform; scaling it would scale that offset too.
    expect(moved?.className).not.toMatch(/scale|transition-transform|translate/);
    expect(moved?.firstElementChild?.className).toMatch(/group-data-\[active=true\]:scale-125/);
  });

  it("flies to the company opened, beside the panel, and frames them all again when it is closed", async () => {
    await act(async () => root.render(<StreetMap pins={pins} inset={384} label="Map" />));
    await act(async () => root.render(<StreetMap pins={pins} inset={384} focus="b" label="Map" />));
    expect(fake.maps[0]?.flights).toEqual([{ center: [-46.6, -23.5], zoom: 15, left: 384 }]);
    const framed = fake.maps[0]?.framed.length ?? 0;
    await act(async () => root.render(<StreetMap pins={pins} inset={384} label="Map" />));
    expect(fake.maps[0]?.framed).toHaveLength(framed + 1);
  });

  it("does not fly anywhere for a company with no pin", async () => {
    await act(async () => root.render(<StreetMap pins={pins} focus="none" label="Map" />));
    expect(fake.maps[0]?.flights).toEqual([]);
  });

  it("makes the active pin stand out", async () => {
    await act(async () => root.render(<StreetMap pins={pins} active="b" label="Map" />));
    expect(pin("Beta Obras")?.dataset.active).toBe("true");
    expect(pin("Construtora Alfa")?.dataset.active).toBe("false");
  });

  it("says so in its place when the browser cannot draw a map, and does not break", async () => {
    fake.gpu.missing = true;
    await act(async () =>
      root.render(<StreetMap pins={pins} label="Map" fallback="No map in this browser" />),
    );
    expect(container.querySelector('section[aria-label="Map"]')?.textContent).toBe(
      "No map in this browser",
    );
  });

  it("writes every place, country and ocean by its Portuguese name alone, and leaves road numbers", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    const map = fake.maps[0]!;
    map.handlers.get("style.load")?.();
    const portuguese = ["coalesce", ["get", "name:pt"], ["get", "name"]];
    expect(map.layout.get("place_country")).toEqual(portuguese);
    expect(map.layout.get("water_name")).toEqual(portuguese);
    expect(map.layout.get("highway_shield")).toEqual(["to-string", ["get", "ref"]]);
  });

  it("draws no credits line in its corner", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    expect(fake.maps[0]?.options.attributionControl).toBe(false);
  });

  it("lifts the dark style so land, water, streets and names can be told apart, and leaves the light one alone", async () => {
    document.documentElement.dataset.theme = "dark";
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    const dark = fake.maps[0]!;
    dark.handlers.get("style.load")?.();
    expect(dark.paint.get("background/background-color")).toBe("#222225");
    expect(dark.paint.get("water/fill-color")).toBe("#141416");
    expect(dark.paint.get("highway_major_inner/line-color")).toBe("#5a5a61");
    expect(dark.paint.get("place_city/text-color")).toBe("#c4c4ca");
    // A layer the style does not have is not painted, and does not break the rest.
    expect(dark.paint.has("place_town/text-color")).toBe(false);

    act(() => root.unmount());
    document.documentElement.dataset.theme = "light";
    root = createRoot(container);
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    const light = fake.maps.at(-1)!;
    light.handlers.get("style.load")?.();
    expect(light.paint.size).toBe(0);
  });

  it("lifts a dark style that arrives after the app switched to dark", async () => {
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    const map = fake.maps[0]!;
    await act(async () => {
      document.documentElement.dataset.theme = "dark";
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    map.handlers.get("style.load")?.();
    expect(map.paint.get("background/background-color")).toBe("#222225");
  });

  it("follows the app's dark appearance", async () => {
    document.documentElement.dataset.theme = "dark";
    await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
    expect(fake.maps[0]?.styles).toEqual(["https://tiles.openfreemap.org/styles/dark"]);
    await act(async () => {
      document.documentElement.dataset.theme = "light";
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fake.maps[0]?.styles.at(-1)).toBe("https://tiles.openfreemap.org/styles/positron");
  });

  it("falls back when the map reports an error before its style ever loads", async () => {
    await act(async () =>
      root.render(<StreetMap pins={pins} label="Map" fallback="Interactive Brazil fallback" />),
    );
    const map = fake.maps[0]!;
    await act(async () => {
      map.handlers.get("error")?.();
    });
    expect(container.querySelector('section[aria-label="Map"]')?.textContent).toBe(
      "Interactive Brazil fallback",
    );
  });

  it("resizes the map when its container changes size", async () => {
    let observedCallback: (() => void) | undefined;
    const originalResizeObserver = globalThis.ResizeObserver;
    class FakeResizeObserver {
      constructor(callback: () => void) {
        observedCallback = callback;
      }
      observe() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    try {
      await act(async () => root.render(<StreetMap pins={pins} label="Map" />));
      const map = fake.maps[0]!;
      expect(observedCallback).toBeDefined();
      observedCallback?.();
      expect(map.resizes).toBeGreaterThanOrEqual(1);
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});
