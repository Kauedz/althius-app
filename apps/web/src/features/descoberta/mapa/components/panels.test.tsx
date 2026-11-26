// @vitest-environment jsdom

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

import { createDevMockDescobertaMapAdapter } from "../dev-mock";
import { estimateStraightLineRoute } from "../routing";
import type { CorridorCompany, DescobertaCompany, RouteStop } from "../types";
import { PointPopover } from "./PointPopover";
import { RadarPanel } from "./RadarPanel";
import { RoutePanel } from "./RoutePanel";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(node: ReactNode) {
  act(() => {
    root.render(node);
  });
}

describe("RadarPanel", () => {
  it("caps 'Adicionar N à lista' to remaining monthly credits and displays upgrade CTA when N > X", async () => {
    const mock = createDevMockDescobertaMapAdapter();
    const radar = await mock.radar({
      latitude: -23.5614,
      longitude: -46.6559,
      radiusKm: 10,
      limit: 20,
    });
    const onAddToList = vi.fn();
    const onUpgrade = vi.fn();
    const onRadiusChange = vi.fn();

    render(
      <RadarPanel
        anchor={{ latitude: -23.5614, longitude: -46.6559, label: "Av. Paulista" }}
        radiusKm={10}
        onRadiusChange={onRadiusChange}
        data={{ ...radar, count: 1_500 }}
        loading={false}
        error={false}
        credits={{ available: 400, monthlyAllowance: 1_000 }}
        adding={false}
        routeCnpjs={new Set()}
        routeFull={false}
        onUseMyLocation={vi.fn()}
        locating={false}
        onAddToList={onAddToList}
        onUpgrade={onUpgrade}
        onAddToRoute={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-testid="radar-credit-balance"]')?.textContent).toContain(
      "400",
    );
    expect(container.querySelector('[data-testid="radar-credit-warning"]')).not.toBeNull();

    const addBtn = container.querySelector<HTMLButtonElement>('[data-testid="radar-add-to-list"]')!;
    expect(addBtn.textContent).toContain("400");
    act(() => addBtn.click());
    expect(onAddToList).toHaveBeenCalledWith(400);

    // Preset shortcut button ("500 m") updates radiusKm to 0.5
    const shortcut500m = [...container.querySelectorAll("button")].find(
      (btn) => btn.textContent?.trim() === "500 m",
    )!;
    act(() => shortcut500m.click());
    expect(onRadiusChange).toHaveBeenCalledWith(0.5);

    // Upgrade button invokes onUpgrade
    const upgradeBtn = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Fazer upgrade"),
    )!;
    act(() => upgradeBtn.click());
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });
});

describe("RoutePanel", () => {
  it("warns when the route corridor holds more companies than listed", () => {
    render(
      <RoutePanel
        stops={stops}
        route={estimateStraightLineRoute(stops)}
        routeLoading={false}
        corridorKm={1.5}
        onCorridorKmChange={vi.fn()}
        corridorCompanies={[]}
        corridorLoading={false}
        corridorTruncated
        onReorder={vi.fn()}
        onRemoveStop={vi.fn()}
        onClearStops={vi.fn()}
        onAddCorridorCompany={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.querySelector('[data-testid="route-corridor-truncated"]')).not.toBeNull();
  });

  const stops: RouteStop[] = [
    {
      id: "12345678000195",
      cnpj: "12345678000195",
      name: "Alfa Contabilidade",
      city: "São Paulo",
      state: "SP",
      latitude: -23.5614,
      longitude: -46.6559,
    },
    {
      id: "32345678000197",
      cnpj: "32345678000197",
      name: "Gama Logística",
      city: "São Paulo",
      state: "SP",
      latitude: -23.5868,
      longitude: -46.6822,
    },
  ];

  it("renders distance/time, reorders stops, opens Google Maps, copies link, and lists corridor prospects", async () => {
    const mock = createDevMockDescobertaMapAdapter();
    const { items } = await mock.mapPoints({
      bbox: { south: -24, north: -23, west: -47, east: -46 },
      limit: 10,
    });
    const corridor: CorridorCompany[] = [{ ...items[4]!, distanceToRouteKm: 0.6 }];
    const onReorder = vi.fn();
    const onAddCorridor = vi.fn();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <RoutePanel
        stops={stops}
        route={estimateStraightLineRoute(stops)}
        routeLoading={false}
        corridorKm={1.5}
        onCorridorKmChange={vi.fn()}
        corridorCompanies={corridor}
        corridorLoading={false}
        onReorder={onReorder}
        onRemoveStop={vi.fn()}
        onClearStops={vi.fn()}
        onAddCorridorCompany={onAddCorridor}
        onClose={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-testid="route-metrics"]')?.textContent).toContain("km");
    expect(container.querySelector('[data-testid="route-corridor-list"]')?.textContent).toContain(
      "Clínica Epsilon",
    );

    const openBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="route-open-google-maps"]',
    )!;
    act(() => openBtn.click());
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining("https://www.google.com/maps/dir/"),
      "_blank",
      "noopener,noreferrer",
    );

    const copyBtn = container.querySelector<HTMLButtonElement>('[data-testid="route-copy-link"]')!;
    await act(async () => {
      copyBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("https://www.google.com/maps/dir/"),
    );

    const moveUp = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Subir parada Gama Logística"]',
    )!;
    act(() => moveUp.click());
    expect(onReorder).toHaveBeenCalledWith(1, 0);

    const addCorridorBtn = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Parada"),
    )!;
    act(() => addCorridorBtn.click());
    expect(onAddCorridor).toHaveBeenCalledWith(corridor[0]);

    openSpy.mockRestore();
  });
});

describe("PointPopover", () => {
  it("renders 'N empresas neste ponto' when multiple companies share coordinates and opens ficha on click", async () => {
    const mock = createDevMockDescobertaMapAdapter();
    const { items } = await mock.mapPoints({
      bbox: { south: -24, north: -23, west: -47, east: -46 },
      limit: 10,
    });
    const pair: DescobertaCompany[] = [items[0]!, items[1]!];
    const onOpenCompany = vi.fn();

    render(
      <PointPopover
        selection={{
          group: {
            key: "-23.5614,-46.6559",
            latitude: -23.5614,
            longitude: -46.6559,
            companies: pair,
          },
          x: 240,
          y: 320,
        }}
        routeCnpjs={new Set()}
        routeFull={false}
        onClose={vi.fn()}
        onOpenCompany={onOpenCompany}
        onAddToRoute={vi.fn()}
        onOpenRadarHere={vi.fn()}
      />,
    );

    const dialog = container.querySelector('[data-testid="map-point-popover"]')!;
    expect(dialog.textContent).toContain("2 empresas neste ponto");
    expect(dialog.textContent).toContain("12.345.678/0001-95");
    expect(dialog.textContent).toContain("22.345.678/0001-96");

    const firstRow = [...dialog.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Alfa Contabilidade"),
    )!;
    act(() => firstRow.click());
    expect(onOpenCompany).toHaveBeenCalledWith(pair[0]);
  });
});
