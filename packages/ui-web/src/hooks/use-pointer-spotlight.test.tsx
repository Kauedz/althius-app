// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePointerSpotlight } from "./use-pointer-spotlight";

function SpotlightCard() {
  const spotlight = usePointerSpotlight<HTMLDivElement>();
  return <div data-testid="card" {...spotlight} />;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SpotlightCard />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("usePointerSpotlight", () => {
  it("tracks pointer coordinates as CSS variables and clears active state on leave", () => {
    const card = container.querySelector<HTMLDivElement>("[data-testid='card']")!;
    card.getBoundingClientRect = () =>
      ({
        left: 100,
        top: 50,
        width: 200,
        height: 100,
        right: 300,
        bottom: 150,
        x: 100,
        y: 50,
        toJSON: () => ({}),
      }) as DOMRect;

    act(() => {
      card.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 145, clientY: 85 }),
      );
    });
    expect(card.style.getPropertyValue("--spot-x")).toBe("45px");
    expect(card.style.getPropertyValue("--spot-y")).toBe("35px");
    expect(card.dataset.spotlight).toBe("active");

    act(() => {
      card.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null }));
    });
    expect(card.dataset.spotlight).toBeUndefined();
  });
});
