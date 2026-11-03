// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhenNear } from "./when-near";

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
  vi.unstubAllGlobals();
});

describe("WhenNear", () => {
  it("holds the place and mounts its content only once it is near the screen", async () => {
    let notify: (entries: { isIntersecting: boolean }[]) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof notify) {
          notify = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    await act(async () =>
      root.render(
        <WhenNear>
          <p>heavy</p>
        </WhenNear>,
      ),
    );
    expect(container.textContent).toBe("");
    await act(async () => notify([{ isIntersecting: false }]));
    expect(container.textContent).toBe("");
    await act(async () => notify([{ isIntersecting: true }]));
    expect(container.textContent).toBe("heavy");
    expect(disconnect).toHaveBeenCalled();
  });

  it("mounts at once where the browser cannot tell", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    await act(async () =>
      root.render(
        <WhenNear>
          <p>heavy</p>
        </WhenNear>,
      ),
    );
    expect(container.textContent).toBe("heavy");
  });
});
