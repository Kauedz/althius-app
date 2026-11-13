// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinToEnd } from "./pin-to-end";

/** A scroll area whose content height can grow after it opened, like a chat whose images load late. */
function scrollArea() {
  const element = document.createElement("div");
  let content = 1000;
  Object.defineProperty(element, "scrollHeight", { get: () => content });
  Object.defineProperty(element, "clientHeight", { value: 400 });
  return {
    element,
    grow: (by: number) => {
      content += by;
    },
  };
}

describe("pinToEnd", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("goes to the end at once and follows content that grows afterwards", () => {
    const { element, grow } = scrollArea();
    const stop = pinToEnd(element);
    expect(element.scrollTop).toBe(1000);
    grow(600);
    vi.advanceTimersByTime(100);
    expect(element.scrollTop).toBe(1600);
    stop();
  });

  it("lets go once the person scrolls", () => {
    const { element, grow } = scrollArea();
    pinToEnd(element);
    element.dispatchEvent(new Event("wheel"));
    grow(600);
    vi.advanceTimersByTime(100);
    expect(element.scrollTop).toBe(1000);
  });

  it("stops following after its time", () => {
    const { element, grow } = scrollArea();
    pinToEnd(element, 200);
    vi.advanceTimersByTime(400);
    grow(600);
    vi.advanceTimersByTime(100);
    expect(element.scrollTop).toBe(1000);
  });
});
