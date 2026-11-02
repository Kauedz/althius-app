// @vitest-environment jsdom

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

import { SignalShelf } from "./signal-shelf";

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

function cards(count: number, onOpen = vi.fn()) {
  return Array.from({ length: count }, (_, index) => (
    <li key={index}>
      <button type="button" onClick={() => onOpen(index)}>
        Card {index}
      </button>
    </li>
  ));
}

const show = (count: number, onOpen = vi.fn()) =>
  act(async () =>
    root.render(
      <SignalShelf id="niche" title="For your niche">
        {cards(count, onOpen)}
      </SignalShelf>,
    ),
  );

const centre = () =>
  [...container.querySelectorAll("li")].findIndex(
    (li) => li.getAttribute("aria-current") === "true",
  );
const arrow = (label: string) =>
  container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

describe("SignalShelf", () => {
  it("names the shelf by its title", async () => {
    await show(3);
    expect(container.querySelector("section")?.getAttribute("id")).toBe("shelf-niche");
    expect(container.querySelector("h2")?.textContent).toBe("For your niche");
  });

  it("holds still with no card", async () => {
    await show(0);
    expect(centre()).toBe(-1);
    expect(arrow("Back in For your niche")?.disabled).toBe(true);
    expect(arrow("Forward in For your niche")?.disabled).toBe(true);
  });

  it("holds still with one card", async () => {
    await show(1);
    expect(centre()).toBe(0);
    expect(arrow("Back in For your niche")?.disabled).toBe(true);
    expect(arrow("Forward in For your niche")?.disabled).toBe(true);
  });

  it("starts near the middle and moves with the arrows", async () => {
    await show(5);
    expect(centre()).toBe(2);
    await act(async () => arrow("Forward in For your niche")?.click());
    expect(centre()).toBe(3);
    await act(async () => arrow("Back in For your niche")?.click());
    await act(async () => arrow("Back in For your niche")?.click());
    expect(centre()).toBe(1);
  });

  it("moves with the arrow keys and stops at the ends", async () => {
    await show(3);
    const list = container.querySelector("ul");
    for (let press = 0; press < 4; press++) {
      await act(async () =>
        list?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })),
      );
    }
    expect(centre()).toBe(2);
    await act(async () =>
      list?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })),
    );
    expect(centre()).toBe(1);
  });

  it("brings a side card to the centre on a click and opens the card at the centre", async () => {
    const onOpen = vi.fn();
    await show(5, onOpen);
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("li button")];
    await act(async () => buttons[3]?.click());
    expect(onOpen).not.toHaveBeenCalled();
    expect(centre()).toBe(3);
    await act(async () => buttons[3]?.click());
    expect(onOpen).toHaveBeenCalledWith(3);
  });
});
