// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShellModuleId } from "../../lib/shell-modules";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { ModuleMenu } from "./module-menu";

const NAMES = [
  "Memory",
  "Accounts and Contacts",
  "Sequences",
  "Signals",
  "Automations",
  "Approvals",
];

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

async function show(
  active: ShellModuleId | null,
  mini = false,
  onSelect = vi.fn(),
  waiting: Partial<Record<ShellModuleId, number>> = {},
) {
  await act(async () =>
    root.render(<ModuleMenu active={active} mini={mini} onSelect={onSelect} waiting={waiting} />),
  );
  return onSelect;
}

const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("nav button")];

describe("ModuleMenu", () => {
  it("renders the six work modules in order", async () => {
    await show(null);
    expect(buttons().map((button) => button.textContent)).toEqual(NAMES);
  });

  it("marks only the active module with aria-current", async () => {
    await show("signals");
    const current = buttons().filter((button) => button.getAttribute("aria-current") === "page");
    expect(current.map((button) => button.textContent)).toEqual(["Signals"]);
  });

  it("marks no row when the chat is open", async () => {
    await show(null);
    expect(container.querySelector('[aria-current="page"]')).toBeNull();
  });

  it("keeps names for screen readers when the sidebar is collapsed", async () => {
    await show(null, true);
    expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual(NAMES);
    expect(container.textContent).toBe("");
  });

  it("reports the chosen module", async () => {
    const onSelect = await show(null);
    await act(async () => buttons()[0]?.click());
    await act(async () => buttons()[1]?.click());
    await act(async () => buttons()[4]?.click());
    await act(async () => buttons()[5]?.click());
    expect(onSelect.mock.calls.map(([id]) => id)).toEqual([
      "memory",
      "accounts",
      "automations",
      "approvals",
    ]);
  });

  it("has a navigation landmark", async () => {
    await show(null);
    expect(container.querySelector("nav")?.getAttribute("aria-label")).toBe("Modules");
  });

  it("counts what waits on the person on that row, and says so to a screen reader", async () => {
    await show(null, false, vi.fn(), { approvals: 3 });
    const approvals = buttons().find((button) =>
      button.getAttribute("aria-label")?.startsWith("Approvals"),
    );
    expect(approvals?.getAttribute("aria-label")).toBe("Approvals (3)");
    expect(approvals?.querySelector("[data-module-waiting]")?.textContent).toBe("3");
    expect(container.querySelectorAll("[data-module-waiting]")).toHaveLength(1);
  });

  it("shows a dot instead of a number when collapsed, and nothing when nothing waits", async () => {
    await show(null, true, vi.fn(), { approvals: 2 });
    expect(container.querySelector("[data-module-waiting]")?.textContent).toBe("");
    await show(null, false, vi.fn(), { approvals: 0 });
    expect(container.querySelector("[data-module-waiting]")).toBeNull();
  });

  it("hides Hub and Marketing from the primary module menu and shows Memory (G25)", async () => {
    await show(null);
    const labels = buttons().map((button) => button.textContent);
    expect(labels).not.toContain("Hub");
    expect(labels).not.toContain("Marketing");
    expect(labels).toContain("Memory");
  });
});
