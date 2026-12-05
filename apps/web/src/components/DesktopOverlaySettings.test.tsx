// @vitest-environment jsdom

import type { AlthiusDesktop } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopOverlaySettings } from "./DesktopOverlaySettings";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete window.althiusDesktop;
});

function fakeOverlay(open: boolean) {
  let changed: ((open: boolean) => void) | undefined;
  const overlay = {
    isOpen: vi.fn(async () => open),
    setOpen: vi.fn(async (next: boolean) => next),
    onChanged: vi.fn((listener: (open: boolean) => void) => {
      changed = listener;
      return () => undefined;
    }),
    present: vi.fn(async () => undefined),
    openInApp: vi.fn(async () => undefined),
  };
  return { overlay, change: (value: boolean) => changed?.(value) };
}

function installOverlays(dockOpen: boolean, islandOpen: boolean) {
  const dock = fakeOverlay(dockOpen);
  const island = fakeOverlay(islandOpen);
  window.althiusDesktop = {
    agentDock: { ...dock.overlay, onNavigate: () => () => undefined },
    agentIsland: island.overlay,
  } as unknown as AlthiusDesktop;
  return { dock, island };
}

const toggle = (id = "agent-dock-toggle") =>
  host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

it("is absent outside the desktop app", () => {
  act(() => root.render(<DesktopOverlaySettings />));
  expect(toggle()).toBeNull();
  expect(toggle("agent-island-toggle")).toBeNull();
});

it("shows whether the dock is open and turns it on", async () => {
  const {
    dock: { overlay: dock, change },
  } = installOverlays(false, false);
  await act(async () => root.render(<DesktopOverlaySettings />));
  expect(toggle()?.getAttribute("aria-checked")).toBe("false");

  await act(async () => toggle()?.click());
  expect(dock.setOpen).toHaveBeenCalledWith(true);
  expect(toggle()?.getAttribute("aria-checked")).toBe("true");

  // Hiding it from the dock itself updates the switch.
  await act(async () => change(false));
  expect(toggle()?.getAttribute("aria-checked")).toBe("false");
});

it("turns the dynamic island off on its own", async () => {
  const { dock, island } = installOverlays(false, true);
  await act(async () => root.render(<DesktopOverlaySettings />));
  expect(toggle("agent-island-toggle")?.getAttribute("aria-checked")).toBe("true");
  await act(async () => toggle("agent-island-toggle")?.click());
  expect(island.overlay.setOpen).toHaveBeenCalledWith(false);
  expect(dock.overlay.setOpen).not.toHaveBeenCalled();
});
