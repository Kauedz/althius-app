// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SHORTCUTS_STORAGE_KEY } from "../lib/keyboard-shortcuts";
import { KeyboardShortcutsSettings } from "./KeyboardShortcutsSettings";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: parts }, ...values);
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<KeyboardShortcutsSettings />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function button(label: string) {
  const found = [...container.querySelectorAll("button")].find(
    (item) => item.getAttribute("aria-label") === label || item.textContent === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function press(init: KeyboardEventInit) {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
}

it("lists every shortcut with its keys and the fixed settings shortcut", () => {
  const text = container.textContent ?? "";
  for (const title of [
    "Search everything",
    "New bot",
    "Previous chat",
    "Next chat",
    "Write a message",
  ]) {
    expect(text).toContain(title);
  }
  expect(text).toContain("Open settings");
  expect(container.querySelectorAll('[data-testid="shortcut-caps"]').length).toBeGreaterThanOrEqual(
    7,
  );
});

it("records new keys, saves them and restores the default", () => {
  act(() => button("Change New bot").click());
  expect(container.textContent).toContain("Press the new keys…");
  press({ key: "j", code: "KeyJ", ctrlKey: true, shiftKey: true });
  expect(JSON.parse(localStorage.getItem(SHORTCUTS_STORAGE_KEY) ?? "{}")).toMatchObject({
    newAgent: { code: "KeyJ", ctrl: true, shift: true },
  });
  act(() => button("Restore").click());
  expect(localStorage.getItem(SHORTCUTS_STORAGE_KEY) ?? "{}").toBe("{}");
});

it("explains why keys can't be used and keeps listening", () => {
  act(() => button("Change New bot").click());
  press({ key: "k", code: "KeyK", ctrlKey: true });
  expect(container.textContent).toContain("Already used by “Search everything”.");
  press({ key: "j", code: "KeyJ" });
  expect(container.textContent).toContain("Hold Ctrl, Alt or ⌘ and press a key.");
  press({ key: "Escape", code: "Escape" });
  expect(container.textContent).not.toContain("Press the new keys…");
  expect(localStorage.getItem(SHORTCUTS_STORAGE_KEY)).toBeNull();
});
