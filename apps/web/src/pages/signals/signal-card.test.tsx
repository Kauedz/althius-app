// @vitest-environment jsdom

import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_NICHES } from "@althius/core/signal-catalog";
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
  id: "abertura-de-vagas",
  familyId: "vagas-e-equipes",
  name: "Abertura de vagas",
  description: "Watches the roles a company opens.",
  nicheIds: SIGNAL_NICHES.map((niche) => niche.id),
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
  it("shows the name, the description and that it fits every niche", async () => {
    await show(<SignalCard type={type()} active={0} onOpen={vi.fn()} />);
    const card = container.querySelector('article[aria-label="Abertura de vagas"]');
    expect(card?.querySelector("h3")?.textContent).toBe("Abertura de vagas");
    expect(card?.textContent).toContain("Watches the roles a company opens.");
    expect(card?.textContent).toContain("All niches");
  });

  it("names the first two niches and counts the rest", async () => {
    const [first, second, third] = SIGNAL_NICHES;
    if (!first || !second || !third) throw new Error("niches missing");
    await show(
      <SignalCard
        type={type({ nicheIds: [first.id, second.id, third.id] })}
        active={0}
        onOpen={vi.fn()}
      />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain(first.name);
    expect(text).toContain(second.name);
    expect(text).not.toContain(third.name);
    expect(text).toContain("+1");
  });

  it.each([
    [0, "0 active monitors"],
    [1, "1 active monitor"],
    [3, "3 active monitors"],
  ])("counts %i active monitors", async (count, label) => {
    await show(<SignalCard type={type()} active={count} onOpen={vi.fn()} />);
    expect(container.textContent).toContain(label);
  });

  it("opens the signal on a click", async () => {
    const onOpen = vi.fn();
    const signal = type();
    await show(<SignalCard type={signal} active={0} onOpen={onOpen} />);
    await act(async () => container.querySelector("button")?.click());
    expect(onOpen).toHaveBeenCalledWith(signal);
  });

  it("gives every signal the same cover, drawn from the four of the brand", () => {
    expect(coverOf("abertura-de-vagas")).toEqual(coverOf("abertura-de-vagas"));
    const images = new Set(
      ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((id) => coverOf(id).image),
    );
    expect(images.size).toBeGreaterThan(1);
    expect(images.size).toBeLessThanOrEqual(4);
  });
});
