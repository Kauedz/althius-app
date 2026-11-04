// @vitest-environment jsdom

import type { Account } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_FILTERS } from "../../lib/accounts/filters";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { FilterChips, FiltersMenu } from "./filters-menu";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const account = (name: string, segment: string | null): Account => ({
  id: name,
  spaceId: "s",
  name,
  domain: null,
  segment,
  fit: null,
  stage: "discovery",
  hotSignals: 0,
  lastSignal: null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
});

const accounts = [account("A", "Logística"), account("B", "Varejo")];

const buttonByText = (text: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) as
    | HTMLButtonElement
    | undefined;

describe("FiltersMenu", () => {
  it("counts the active filters on the button", async () => {
    await act(async () =>
      root.render(
        <FiltersMenu
          accounts={accounts}
          filters={{ ...NO_FILTERS, fit: ["fit"], segments: ["Varejo"] }}
          onChange={vi.fn()}
          onClear={vi.fn()}
        />,
      ),
    );
    const trigger = buttonByText("Filters");
    expect(trigger?.textContent).toContain("2");
  });

  it("offers the four groups and reports a choice", async () => {
    const onChange = vi.fn();
    await act(async () =>
      root.render(
        <FiltersMenu
          accounts={accounts}
          filters={NO_FILTERS}
          onChange={onChange}
          onClear={vi.fn()}
        />,
      ),
    );
    await act(async () => buttonByText("Filters")?.click());
    const legends = [...document.body.querySelectorAll("legend")].map((l) => l.textContent);
    expect(legends).toEqual(["Fit", "Segment", "Signals", "Contacts"]);
    const notFit = document.body.querySelector<HTMLElement>('[aria-label="Not a fit"]');
    await act(async () => notFit?.click());
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, fit: ["not_fit"] });
    const withSignals = document.body.querySelector<HTMLElement>('[aria-label="With signals"]');
    await act(async () => withSignals?.click());
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, signal: "with" });
  });

  it("lists the workspace's segments", async () => {
    await act(async () =>
      root.render(
        <FiltersMenu
          accounts={accounts}
          filters={NO_FILTERS}
          onChange={vi.fn()}
          onClear={vi.fn()}
        />,
      ),
    );
    await act(async () => buttonByText("Filters")?.click());
    expect(document.body.querySelector('[aria-label="Logística"]')).not.toBeNull();
    expect(document.body.querySelector('[aria-label="Varejo"]')).not.toBeNull();
  });
});

describe("FilterChips", () => {
  it("removes one filter from its chip", async () => {
    const onChange = vi.fn();
    await act(async () =>
      root.render(
        <FilterChips
          filters={{ ...NO_FILTERS, fit: ["fit"], segments: ["Varejo"] }}
          onChange={onChange}
          onClear={vi.fn()}
        />,
      ),
    );
    await act(async () =>
      document.body.querySelector<HTMLElement>('[aria-label="Remove filter Fit"]')?.click(),
    );
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, segments: ["Varejo"] });
  });

  it("clears everything", async () => {
    const onClear = vi.fn();
    await act(async () =>
      root.render(
        <FilterChips
          filters={{ ...NO_FILTERS, fit: ["fit"] }}
          onChange={vi.fn()}
          onClear={onClear}
        />,
      ),
    );
    await act(async () => buttonByText("Clear filters")?.click());
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("shows nothing without filters", async () => {
    await act(async () =>
      root.render(<FilterChips filters={NO_FILTERS} onChange={vi.fn()} onClear={vi.fn()} />),
    );
    expect(container.innerHTML).toBe("");
  });
});
