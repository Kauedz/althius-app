// @vitest-environment jsdom

import type { AlthiusDesktop } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentDockSetting } from "./AgentDockSetting";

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

function installDock(open: boolean) {
  let changed: ((open: boolean) => void) | undefined;
  const dock = {
    isOpen: vi.fn(async () => open),
    setOpen: vi.fn(async (next: boolean) => next),
    onChanged: vi.fn((listener: (open: boolean) => void) => {
      changed = listener;
      return () => undefined;
    }),
    present: vi.fn(async () => undefined),
    openInApp: vi.fn(async () => undefined),
    onNavigate: vi.fn(() => () => undefined),
  };
  window.althiusDesktop = { agentDock: dock } as unknown as AlthiusDesktop;
  return { dock, change: (value: boolean) => changed?.(value) };
}

const toggle = () => host.querySelector<HTMLElement>('[data-testid="agent-dock-toggle"]');

it("is absent outside the desktop app", () => {
  act(() => root.render(<AgentDockSetting />));
  expect(toggle()).toBeNull();
});

it("shows whether the dock is open and turns it on", async () => {
  const { dock, change } = installDock(false);
  await act(async () => root.render(<AgentDockSetting />));
  expect(toggle()?.getAttribute("aria-checked")).toBe("false");

  await act(async () => toggle()?.click());
  expect(dock.setOpen).toHaveBeenCalledWith(true);
  expect(toggle()?.getAttribute("aria-checked")).toBe("true");

  // Hiding it from the dock itself updates the switch.
  await act(async () => change(false));
  expect(toggle()?.getAttribute("aria-checked")).toBe("false");
});
