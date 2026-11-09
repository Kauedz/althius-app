// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MENU_ITEM_SELECTOR, useGlideHighlight } from "./glide-highlight";

function Menu() {
  const glide = useGlideHighlight(MENU_ITEM_SELECTOR);
  return (
    <div data-testid="menu" className="relative" {...glide.handlers}>
      {glide.element}
      <div role="menuitem" tabIndex={-1}>
        One
      </div>
      <div role="menuitem" tabIndex={-1}>
        Two
      </div>
      <div role="menuitem" tabIndex={-1} data-variant="destructive">
        Delete
      </div>
    </div>
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Menu />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const highlight = () => container.querySelector<HTMLElement>('[data-slot="glide-highlight"]')!;
const item = (name: string) =>
  [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (element) => element.textContent === name,
  )!;
const hover = (name: string) =>
  act(() => {
    item(name).dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  });

describe("useGlideHighlight", () => {
  it("starts hidden and shows over the item the pointer is on", () => {
    expect(highlight().style.opacity).toBe("0");
    hover("One");
    expect(highlight().style.opacity).toBe("1");
  });

  it("glides from one item to the next for the pointer, and not for the first one", () => {
    hover("One");
    expect(highlight().classList.contains("transition-none")).toBe(true);
    hover("Two");
    expect(highlight().classList.contains("transition-none")).toBe(false);
  });

  it("jumps for the keyboard", () => {
    hover("One");
    act(() => {
      container
        .querySelector('[data-testid="menu"]')
        ?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" }));
    });
    act(() => item("Two").focus());
    expect(highlight().style.opacity).toBe("1");
    expect(highlight().classList.contains("transition-none")).toBe(true);
  });

  it("takes the destructive tone over a destructive item", () => {
    hover("Delete");
    expect(highlight().className).toContain("bg-destructive/10");
    hover("One");
    expect(highlight().className).not.toContain("bg-destructive/10");
  });

  it("clears a moment after the pointer leaves the menu", () => {
    vi.useFakeTimers();
    hover("One");
    act(() => {
      container
        .querySelector('[data-testid="menu"]')
        ?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null }));
    });
    expect(highlight().style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(highlight().style.opacity).toBe("0");
  });
});
