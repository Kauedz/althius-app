// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAfterFirstFrame, useCountUp } from "./count-up";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let now = 0;
let callbacks = new Map<number, (time: number) => void>();
let next = 1;

function Probe({ target }: { target: number }) {
  const counted = useCountUp(target, 1000);
  const ready = useAfterFirstFrame();
  return <p data-ready={String(ready)}>{counted}</p>;
}

/** Draws the frames due at `time`, as the browser would. */
async function frameAt(time: number) {
  now = time;
  const due = [...callbacks];
  callbacks = new Map();
  await act(async () => {
    for (const [, callback] of due) callback(now);
  });
}

function motion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce") }));
  vi.stubGlobal("requestAnimationFrame", (callback: (time: number) => void) => {
    const id = next++;
    callbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => callbacks.delete(id));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  callbacks = new Map();
  now = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("counting up", () => {
  it("starts at zero, slows as it arrives, and ends on the value", async () => {
    motion(false);
    await act(async () => root.render(<Probe target={200} />));
    expect(host.textContent).toBe("0");
    await frameAt(0);
    await frameAt(500);
    const halfway = Number(host.textContent);
    expect(halfway).toBeGreaterThan(100);
    expect(halfway).toBeLessThan(200);
    await frameAt(1000);
    expect(host.textContent).toBe("200");
    expect(callbacks.size).toBe(0);
  });

  it("is the value from the start with reduced motion", async () => {
    motion(true);
    await act(async () => root.render(<Probe target={200} />));
    expect(host.textContent).toBe("200");
    expect(host.querySelector("p")?.dataset.ready).toBe("true");
    expect(callbacks.size).toBe(0);
  });

  it("is the value from the start where frames cannot be drawn", async () => {
    vi.stubGlobal("matchMedia", undefined);
    await act(async () => root.render(<Probe target={85} />));
    expect(host.textContent).toBe("85");
  });

  it("lets a bar start from nothing for one frame, then grow", async () => {
    motion(false);
    await act(async () => root.render(<Probe target={10} />));
    expect(host.querySelector("p")?.dataset.ready).toBe("false");
    await frameAt(16);
    expect(host.querySelector("p")?.dataset.ready).toBe("true");
  });

  it("stops asking for frames when it goes away", async () => {
    motion(false);
    await act(async () => root.render(<Probe target={200} />));
    expect(callbacks.size).toBeGreaterThan(0);
    await act(async () => root.render(<div />));
    expect(callbacks.size).toBe(0);
  });
});
