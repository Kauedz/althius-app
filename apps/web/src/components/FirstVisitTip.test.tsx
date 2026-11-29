// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { FirstVisitTip } from "./FirstVisitTip";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const show = (id = "accounts") =>
  act(() =>
    root.render(
      <FirstVisitTip id={id}>
        <span>What this is for</span>
      </FirstVisitTip>,
    ),
  );

describe("FirstVisitTip", () => {
  it("shows once, goes away with a click, and stays away for the session", () => {
    show();
    expect(container.textContent).toContain("What this is for");
    act(() => container.querySelector("button")?.click());
    expect(container.textContent).not.toContain("What this is for");
    act(() => root.unmount());
    root = createRoot(container);
    show();
    expect(container.textContent).not.toContain("What this is for");
  });

  it("keeps each area's tip apart", () => {
    show("accounts");
    act(() => container.querySelector("button")?.click());
    act(() => root.unmount());
    root = createRoot(container);
    show("signals");
    expect(container.textContent).toContain("What this is for");
  });

  it("still shows when the browser refuses session storage", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    show();
    expect(container.textContent).toContain("What this is for");
    act(() => container.querySelector("button")?.click());
    expect(container.textContent).not.toContain("What this is for");
    get.mockRestore();
    set.mockRestore();
  });
});
