// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    Trans: ({ children }: { children?: ReactNode }) => children ?? null,
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
  };
});

const fakeMap = vi.hoisted(() => {
  type Handler = (event?: any) => void;
  const instances: FakeMapLibre[] = [];
  const state = { failWebGl: false };

  class FakeMapLibre {
    container: HTMLElement;
    styles: unknown[] = [];
    handlers = new Map<string, Handler[]>();
    sources = new Map<string, { data: unknown; setData: (d: unknown) => void }>();
    layers = new Map<string, { id: string; visibility?: string }>();
    flights: Array<{ center: [number, number]; zoom?: number }> = [];
    zoomValue = 4;
    zoomInCalls = 0;
    zoomOutCalls = 0;

    constructor(options: { container: HTMLElement; style: unknown }) {
      if (state.failWebGl) throw new Error("WebGL2 unavailable");
      this.container = options.container;
      this.styles.push(options.style);
      instances.push(this);
    }
    on(event: string, cb: Handler) {
      const list = this.handlers.get(event) ?? [];
      list.push(cb);
      this.handlers.set(event, list);
    }
    emit(event: string, payload?: unknown) {
      for (const cb of this.handlers.get(event) ?? []) cb(payload);
    }
    getStyle() {
      return { layers: [] };
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
    addSource(id: string, spec: { data: unknown }) {
      const entry = {
        data: spec.data,
        setData: (next: unknown) => {
          entry.data = next;
        },
      };
      this.sources.set(id, entry);
    }
    getLayer(id: string) {
      return this.layers.get(id);
    }
    addLayer(spec: { id: string }) {
      this.layers.set(spec.id, { id: spec.id, visibility: "visible" });
    }
    setLayoutProperty(id: string, prop: string, value: unknown) {
      const layer = this.layers.get(id);
      if (layer && prop === "visibility") layer.visibility = String(value);
    }
    getLayoutProperty() {
      return undefined;
    }
    setPaintProperty() {}
    styleOptions: unknown[] = [];
    setStyle(style: unknown, options?: unknown) {
      this.styles.push(style);
      this.styleOptions.push(options);
    }
    getBounds() {
      return {
        getSouth: () => -25,
        getNorth: () => -19,
        getWest: () => -53,
        getEast: () => -44,
      };
    }
    getCenter() {
      return { lng: -46.63, lat: -23.55 };
    }
    getZoom() {
      return this.zoomValue;
    }
    zoomIn() {
      this.zoomInCalls += 1;
      this.zoomValue += 1;
    }
    zoomOut() {
      this.zoomOutCalls += 1;
      this.zoomValue -= 1;
    }
    flyTo(opts: { center: [number, number]; zoom?: number }) {
      this.flights.push(opts);
      if (opts.zoom !== undefined) this.zoomValue = opts.zoom;
    }
    easeTo(opts: { center: [number, number]; zoom?: number }) {
      this.flights.push(opts);
      if (opts.zoom !== undefined) this.zoomValue = opts.zoom;
    }
    fitBounds() {}
    queryRenderedFeatures() {
      return fakeMap.nextHits;
    }
    resize() {}
    remove() {}
  }

  class LngLatBounds {}
  return {
    instances,
    state,
    nextHits: [] as Array<{
      layer: { id: string };
      properties?: Record<string, unknown>;
      geometry: { type: string; coordinates: unknown };
    }>,
    FakeMapLibre,
    LngLatBounds,
    setWorkerUrl: vi.fn(),
  };
});

vi.mock("maplibre-gl", () => ({
  Map: fakeMap.FakeMapLibre,
  LngLatBounds: fakeMap.LngLatBounds,
  setWorkerUrl: fakeMap.setWorkerUrl,
}));

vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?url", () => ({
  default: "/worker.mjs",
}));

import { toast } from "@althius/ui-web";
import { DescobertaMapaTab } from "./DescobertaMapaTab";
import { createRpcDescobertaMapAdapter } from "./data-adapter";
import { createDevMockDescobertaMapAdapter } from "./dev-mock";

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fakeMap.instances.length = 0;
  fakeMap.state.failWebGl = false;
  fakeMap.nextHits = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  queryClient.clear();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("DescobertaMapaTab", () => {
  it("loads UF aggregates, renders Resumos das Análises + legend, toggles map style/fullscreen, and triggers Radar on map click", async () => {
    const adapter = createDevMockDescobertaMapAdapter();
    const mapAggSpy = vi.spyOn(adapter, "mapAggregates");
    const radarSpy = vi.spyOn(adapter, "radar");

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <DescobertaMapaTab
            filters={{ cnaes: ["6920601"] }}
            adapter={adapter}
            credits={{ available: 250, monthlyAllowance: 1_000 }}
          />
        </QueryClientProvider>,
      );
    });

    await flush();

    const map = fakeMap.instances[0]!;
    expect(map).toBeDefined();
    act(() => map.emit("style.load"));
    await flush();

    // UF aggregates loaded with active filters
    expect(mapAggSpy).toHaveBeenCalledWith(
      expect.objectContaining({ level: "uf", filters: { cnaes: ["6920601"] } }),
      expect.anything(),
    );

    // Resumos das Análises & Choropleth legend visible at Brazil zoom
    const summary = container.querySelector('[data-testid="map-analysis-summary"]')!;
    expect(summary.textContent).toContain("Analysis summaries");
    expect(summary.textContent).toContain("São Paulo");
    expect(container.querySelector('[data-testid="map-choropleth-legend"]')).not.toBeNull();

    // Clicking SP row in summary flies map to SP
    const spButton = [...summary.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("São Paulo"),
    )!;
    act(() => spButton.click());
    expect(map.flights.length).toBeGreaterThanOrEqual(1);

    // Toggle the detailed base style (open OpenFreeMap style, no satellite imagery)
    const satBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Detailed map"]')!;
    act(() => satBtn.click());
    expect(map.styles.length).toBe(2);
    // A full style rebuild, so the overlay layers come back on style.load.
    expect(map.styleOptions[0]).toEqual({ diff: false });

    // Toggle Fullscreen (CSS fallback in jsdom)
    const fsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Full screen"]')!;
    act(() => fsBtn.click());
    expect(
      container
        .querySelector('[data-testid="descoberta-mapa-tab"]')
        ?.getAttribute("data-fullscreen"),
    ).toBe("true");

    // Activate Radar mode and click map to query descoberta.radar
    const radarBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Radar"]')!;
    act(() => radarBtn.click());
    expect(container.querySelector('[data-testid="map-radar-panel"]')).not.toBeNull();

    act(() => {
      map.emit("click", {
        lngLat: { lat: -23.5614, lng: -46.6559 },
        point: { x: 200, y: 200 },
        originalEvent: { shiftKey: false },
      });
    });
    await flush();

    expect(radarSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: -23.5614,
        longitude: -46.6559,
        radiusKm: 5,
      }),
      expect.anything(),
    );
    expect(container.querySelector('[data-testid="radar-credit-balance"]')?.textContent).toContain(
      "250",
    );
  });

  it("adds companies to route via Shift+click, opens multi-company popover on click, and draws an area polygon", async () => {
    const adapter = createDevMockDescobertaMapAdapter();

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <DescobertaMapaTab
            adapter={adapter}
            credits={{ available: 1_000, monthlyAllowance: 1_000 }}
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    const map = fakeMap.instances[0]!;
    map.zoomValue = 13;
    act(() => map.emit("style.load"));
    await flush();

    // Regular click on shared coordinate opens "2 companies at this point" popover
    fakeMap.nextHits = [
      {
        layer: { id: "descoberta-point-circles" },
        properties: { groupKey: "-23.5614,-46.6559", groupSize: 2 },
        geometry: { type: "Point", coordinates: [-46.6559, -23.5614] },
      },
    ];
    act(() => {
      map.emit("click", {
        lngLat: { lat: -23.5614, lng: -46.6559 },
        point: { x: 220, y: 310 },
        originalEvent: { shiftKey: false },
      });
    });
    await flush();
    expect(container.querySelector('[data-testid="map-point-popover"]')?.textContent).toContain(
      "2 companies at this point",
    );

    // Shift+click adds directly to the route planner
    act(() => {
      map.emit("click", {
        lngLat: { lat: -23.5614, lng: -46.6559 },
        point: { x: 220, y: 310 },
        originalEvent: { shiftKey: true },
      });
    });
    await flush();
    expect(container.querySelector('[data-testid="map-route-panel"]')?.textContent).toContain(
      "Alfa Contabilidade",
    );

    // Draw area tool adds 3 vertices and closes the polygon
    fakeMap.nextHits = [];
    const drawBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Draw area"]')!;
    act(() => drawBtn.click());

    for (const [lng, lat] of [
      [-46.7, -23.6],
      [-46.6, -23.6],
      [-46.6, -23.5],
    ]) {
      act(() => {
        map.emit("click", {
          lngLat: { lat, lng },
          point: { x: 150, y: 150 },
          originalEvent: { shiftKey: false },
        });
      });
    }
    const closeAreaBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Close area"),
    )!;
    act(() => closeAreaBtn.click());
    await flush();

    expect(container.querySelector('[data-testid="map-analysis-summary"]')?.textContent).toContain(
      "in the drawn area",
    );
  });

  it("falls back gracefully to BrazilMap SVG when WebGL2 is unavailable", async () => {
    fakeMap.state.failWebGl = true;
    const adapter = createDevMockDescobertaMapAdapter();

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <DescobertaMapaTab
            adapter={adapter}
            credits={{ available: 1_000, monthlyAllowance: 1_000 }}
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    expect(container.querySelector('[data-testid="map-webgl-fallback"]')).not.toBeNull();
  });
});

describe("Descoberta map backend wiring", () => {
  it("calls the real descoberta procedures with the given input", async () => {
    const client = {
      descoberta: {
        mapAggregates: vi.fn(async () => ({ level: "uf", geoPrecision: "cep", buckets: [] })),
        mapPoints: vi.fn(async () => ({ items: [], truncated: false, geoPrecision: "cep" })),
        radar: vi.fn(async () => ({
          count: 0,
          countIsExact: true,
          nearest: [],
          geoPrecision: "cep",
        })),
        geoCoverage: vi.fn(async () => ({})),
        corridor: vi.fn(async () => ({ items: [], truncated: true, geoPrecision: "cep" })),
        listQuota: vi.fn(async () => ({
          monthlyQuota: 1000,
          used: 10,
          remaining: 990,
          resetsAt: "x",
        })),
        addToList: vi.fn(async () => ({})),
      },
    };
    const adapter = createRpcDescobertaMapAdapter(client as never);
    await adapter.mapAggregates({ level: "uf", filters: { states: ["SP"] } });
    await adapter.corridor({
      path: [
        [-46.6, -23.5],
        [-46.7, -23.6],
      ],
      corridorKm: 1,
    });
    await adapter.listQuota();
    await adapter.addToList({ source: { kind: "cnpjs", cnpjs: ["11222333000181"] }, max: 1 });
    expect(client.descoberta.mapAggregates).toHaveBeenCalledWith(
      { level: "uf", filters: { states: ["SP"] } },
      expect.anything(),
    );
    expect(client.descoberta.corridor).toHaveBeenCalledWith(
      {
        path: [
          [-46.6, -23.5],
          [-46.7, -23.6],
        ],
        corridorKm: 1,
      },
      expect.anything(),
    );
    expect(client.descoberta.listQuota).toHaveBeenCalled();
    expect(client.descoberta.addToList).toHaveBeenCalledWith({
      source: { kind: "cnpjs", cnpjs: ["11222333000181"] },
      max: 1,
    });
  });

  it("adds the radar through addToList and reports a partial result", async () => {
    const adapter = createDevMockDescobertaMapAdapter();
    const addSpy = vi.spyOn(adapter, "addToList").mockResolvedValue({
      requested: 5,
      added: 3,
      alreadyInAccounts: 0,
      skipped: 2,
      overQuota: 0,
      remainingQuota: 247,
      monthlyQuota: 1000,
      resetsAt: "2026-12-01T03:00:00.000Z",
    });
    const warning = vi.spyOn(toast, "warning").mockImplementation(() => "id");

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <DescobertaMapaTab
            filters={{ cnaes: ["6920601"] }}
            adapter={adapter}
            credits={{ available: 250, monthlyAllowance: 1_000 }}
          />
        </QueryClientProvider>,
      );
    });
    await flush();
    const map = fakeMap.instances[0]!;
    act(() => map.emit("style.load"));
    await flush();

    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Radar"]')!.click());
    act(() => {
      map.emit("click", {
        lngLat: { lat: -23.5614, lng: -46.6559 },
        point: { x: 200, y: 200 },
        originalEvent: { shiftKey: false },
      });
    });
    await flush();

    const addButton = container.querySelector<HTMLButtonElement>(
      '[data-testid="radar-add-to-list"]',
    )!;
    expect(addButton.disabled).toBe(false);
    await act(async () => addButton.click());
    await flush();

    expect(addSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        source: expect.objectContaining({ kind: "radar", latitude: -23.5614, longitude: -46.6559 }),
      }),
    );
    expect(addSpy.mock.calls[0]![0].max).toBeLessThanOrEqual(250);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("3 of 5"));
    warning.mockRestore();
  });

  it("does not offer to add anything while the monthly quota is loading", async () => {
    const adapter = createDevMockDescobertaMapAdapter();
    vi.spyOn(adapter, "listQuota").mockImplementation(() => new Promise(() => {}));

    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <DescobertaMapaTab filters={{}} adapter={adapter} />
        </QueryClientProvider>,
      );
    });
    await flush();
    const map = fakeMap.instances[0]!;
    act(() => map.emit("style.load"));
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Radar"]')!.click());
    act(() => {
      map.emit("click", {
        lngLat: { lat: -23.5614, lng: -46.6559 },
        point: { x: 200, y: 200 },
        originalEvent: { shiftKey: false },
      });
    });
    await flush();
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="radar-add-to-list"]')!.disabled,
    ).toBe(true);
    expect(
      container.querySelector('[data-testid="radar-credit-balance"]')?.textContent,
    ).not.toContain("1.000");
  });
});
