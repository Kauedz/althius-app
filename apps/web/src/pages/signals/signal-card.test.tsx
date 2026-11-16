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
import { coverOf } from "./signal-cover";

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

  it("rounds the cover with the card, so the corners stay round when the card is raised on hover", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector("article");
    expect(card?.className).toContain("rounded-xl");
    expect(card?.className).toContain("overflow-hidden");
    const cover = card?.querySelector(".signal-cover");
    expect(cover?.className).toContain("rounded-t-[inherit]");
  });

  it("opens the signal on a click", async () => {
    const onOpen = vi.fn();
    const signal = type();
    await show(<SignalCard type={signal} active={0} onOpen={onOpen} />);
    await act(async () => container.querySelector("button")?.click());
    expect(onOpen).toHaveBeenCalledWith(signal);
  });

  it("gives every signal the same cover, drawn from the brand's drawing and six scribbles", () => {
    expect(coverOf("vagas")).toEqual(coverOf("vagas"));
    const covers = new Set(
      Array.from({ length: 40 }, (_, index) => coverOf(`signal-${index}`).scribble),
    );
    expect(covers.size).toBeGreaterThan(3);
    expect(covers.size).toBeLessThanOrEqual(7);
    for (const scribble of covers) {
      if (scribble !== null) expect(scribble).toBeLessThan(6);
    }
  });
});
