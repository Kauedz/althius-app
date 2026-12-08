// @vitest-environment jsdom

import type { SignalType } from "@althius/core/signal-catalog";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SignalCard } from "./signal-card";

const type = (overrides: Partial<SignalType> = {}): SignalType => ({
  id: "vagas",
  familyId: "pessoas-e-equipes",
  name: "Vagas",
  description: "Watches the roles a company opens.",
  nicheIds: [],
  kinds: [],
  use: "ambos",
  ...overrides,
});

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

const show = (node: ReactNode) => act(async () => root.render(<ul>{node}</ul>));

describe("SignalCard", () => {
  it("shows the name and the description", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector('article[aria-label="Job openings"]');
    expect(card?.querySelector("h3")?.textContent).toBe("Job openings");
    expect(card?.textContent).toContain("Open jobs at the company, by role or department.");
  });

  it("falls back to original text for unmapped custom signals", async () => {
    const custom = type({
      id: "custom-sig",
      name: "Custom Signal",
      description: "Custom description text.",
    });
    await show(<SignalCard type={custom} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector('article[aria-label="Custom Signal"]');
    expect(card?.querySelector("h3")?.textContent).toBe("Custom Signal");
    expect(card?.textContent).toContain("Custom description text.");
  });

  it.each([
    [0, "0 active monitors"],
    [1, "1 active monitor"],
    [3, "3 active monitors"],
  ])("counts %i active monitors", async (count, label) => {
    await show(<SignalCard type={type()} active={count} onOpen={vi.fn()} />);
    expect(container.textContent).toContain(label);
  });

  it("is a 16px data card, with no cover and no light following the pointer", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector("article");
    expect(card?.className).toContain("rounded-2xl");
    expect(card?.className).not.toContain("overflow-hidden");
    expect(container.querySelector(".signal-cover")).toBeNull();
    expect(container.querySelector(".ui-spotlight-card")).toBeNull();
  });

  it("shows the active monitors as the big number in Oswald 200", async () => {
    await show(<SignalCard type={type()} active={3} onOpen={vi.fn()} />);
    const number = container.querySelector('article > span[class*="text-[46px]"]');
    expect(number?.textContent).toBe("3");
    expect(number?.className).toContain("font-heading");
    expect(number?.className).toContain("font-extralight");
  });

  it("stands out in bone when monitors are active and stays graphite when dormant", async () => {
    await show(<SignalCard type={type()} active={3} onOpen={vi.fn()} />);
    expect(container.querySelector("article")?.className).toContain("bg-bone");
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    expect(container.querySelector("article")?.className).toContain("bg-card");
    expect(container.querySelector("article")?.className).not.toContain("bg-bone");
  });

  it("lets tone override the active-count rule", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} tone="bone" />);
    expect(container.querySelector("article")?.className).toContain("bg-bone");
    await show(<SignalCard type={type()} active={3} onOpen={vi.fn()} tone="graphite" />);
    expect(container.querySelector("article")?.className).toContain("bg-card");
  });

  it("draws the family icon by hand, 20px in the top-right corner", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector("article");
    const icon = card?.querySelector(":scope > span > svg");
    expect(icon?.getAttribute("stroke-width")).toBe("1.8");
    expect(icon?.getAttribute("fill")).toBe("none");
    expect(icon?.classList.contains("size-5")).toBe(true);
  });

  it("carries no temperature: a catalog type has none to show", async () => {
    await show(<SignalCard type={type()} active={3} onOpen={vi.fn()} />);
    expect(container.querySelector(".signal-pulse")).toBeNull();
    expect(container.textContent).not.toMatch(/hot|warm|cold/i);
  });

  it("opens the signal on a click", async () => {
    const onOpen = vi.fn();
    const signal = type();
    await show(<SignalCard type={signal} active={0} onOpen={onOpen} />);
    await act(async () => container.querySelector("button")?.click());
    expect(onOpen).toHaveBeenCalledWith(signal);
  });
});
