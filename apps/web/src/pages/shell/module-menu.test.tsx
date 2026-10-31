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
  "Accounts and Contacts",
  "Sequences",
  "Agents",
  "Signals",
  "Approvals",
  "Connections",
  "Settings",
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

async function show(active: ShellModuleId, mini = false, onSelect = vi.fn()) {
  await act(async () =>
    root.render(<ModuleMenu active={active} mini={mini} onSelect={onSelect} />),
  );
  return onSelect;
}

const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("nav button")];

describe("ModuleMenu", () => {
  it("renders the seven modules in order with short names", async () => {
    await show("agents");
    expect(buttons().map((button) => button.textContent)).toEqual(NAMES);
  });

  it("marks only the active module with aria-current", async () => {
    await show("signals");
    const current = buttons().filter((button) => button.getAttribute("aria-current") === "page");
    expect(current.map((button) => button.textContent)).toEqual(["Signals"]);
  });

  it("keeps names for screen readers when the sidebar is collapsed", async () => {
    await show("agents", true);
    expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual(NAMES);
    expect(container.textContent).toBe("");
  });

  it("reports the chosen module", async () => {
    const onSelect = await show("agents");
    await act(async () => buttons()[0]?.click());
    await act(async () => buttons()[6]?.click());
    expect(onSelect.mock.calls.map(([id]) => id)).toEqual(["accounts", "settings"]);
  });

  it("has a navigation landmark", async () => {
    await show("agents");
    expect(container.querySelector("nav")?.getAttribute("aria-label")).toBe("Modules");
  });
});
