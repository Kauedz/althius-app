// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComputerModeCard } from "./ComputerModeCard";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Parameters<typeof ComputerModeCard>[0]) {
  act(() => root.render(<ComputerModeCard {...props} />));
  const card = container.querySelector<HTMLElement>('[data-testid="computer-mode-card"]');
  if (!card) throw new Error("card not rendered");
  return card;
}

const VENDOR_NAMES = /docker|e2b|novita|daytona|boat|supervisor|sandbox|composio|treg|apify/i;

describe("ComputerModeCard", () => {
  it("describes the private cloud computer, its persistence and idle sleep", () => {
    const card = render({ sandboxProvider: "docker", idleMinutes: 10 });
    expect(card.dataset.computerMode).toBe("cloud");
    expect(card.textContent).toContain("Cloud computer");
    expect(card.textContent).toContain("Active");
    expect(card.textContent).toContain("Sleeps after 10 minutes");
    expect(card.textContent).toContain("stay signed in");
    expect(card.textContent).toContain("More computer actions");
  });

  it("says the computer stays on when idle sleep is off", () => {
    const card = render({ sandboxProvider: "e2b", idleMinutes: null });
    expect(card.dataset.computerMode).toBe("cloud");
    expect(card.textContent).not.toContain("Sleeps after");
    expect(card.textContent).toContain("Stays on while bots work");
  });

  it("explains local development mode without a Linux desktop", () => {
    const card = render({ sandboxProvider: "desktop" });
    expect(card.dataset.computerMode).toBe("this-device");
    expect(card.textContent).toContain("This computer");
    expect(card.textContent).toContain("home folder");
    expect(card.textContent).toContain("Local development");
  });

  it("shows computers as off when the server has none", () => {
    const card = render({ sandboxProvider: "none" });
    expect(card.dataset.computerMode).toBe("off");
    expect(card.textContent).toContain("No computer");
    expect(card.textContent).toContain("Off");
  });

  it("never names the runtime or vendor behind the computer", () => {
    for (const sandboxProvider of [
      "docker",
      "e2b",
      "novita",
      "daytona",
      "boat",
      "desktop",
      "none",
    ]) {
      expect(render({ sandboxProvider, idleMinutes: 10 }).textContent).not.toMatch(VENDOR_NAMES);
    }
  });

  it("shows live cloud computer states and renders maintenance actions when provided", () => {
    const booting = render({
      sandboxProvider: "docker",
      idleMinutes: 15,
      computerState: "booting",
    });
    expect(booting.textContent).toContain("Booting");

    const asleep = render({
      sandboxProvider: "docker",
      idleMinutes: 15,
      computerState: "suspended",
    });
    expect(asleep.textContent).toContain("Asleep");

    const recovery = render({
      sandboxProvider: "docker",
      idleMinutes: 15,
      computerState: "error",
      actions: <button type="button">Reset computer</button>,
    });
    expect(recovery.textContent).toContain("Needs recovery");
    expect(recovery.textContent).toContain("Reset computer");
  });
});
