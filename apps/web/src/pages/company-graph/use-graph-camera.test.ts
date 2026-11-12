// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGraphCamera } from "./use-graph-camera";

let viewport: HTMLDivElement;
let plane: HTMLDivElement;
let label: HTMLSpanElement;
let detach: (() => void) | undefined;
const onZoom = vi.fn();
/** The whole 1000x400 plane in a 500x400 viewport: half size, centred (jsdom writes the last 0 without its unit). */
const FIT = /^translate3d\(0px, 100px, 0(px)?\) scale\(0\.5\)$/;

function mount(reducedMotion: boolean) {
  window.matchMedia = vi.fn(() => ({ matches: reducedMotion })) as unknown as typeof matchMedia;
  viewport = document.createElement("div");
  Object.defineProperty(viewport, "clientWidth", { value: 500 });
  Object.defineProperty(viewport, "clientHeight", { value: 400 });
  plane = document.createElement("div");
  label = document.createElement("span");
  viewport.append(plane);
  document.body.append(viewport);
  const camera = createGraphCamera(onZoom);
  camera.setWorld({ width: 1000, height: 400 });
  detach = camera.attach({ viewport, plane, label, pattern: null });
  return camera;
}

function pointer(type: string, init: { x: number; y: number; id?: number }) {
  const event = new MouseEvent(type, {
    clientX: init.x,
    clientY: init.y,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(event, {
    pointerId: { value: init.id ?? 1 },
    pointerType: { value: "mouse" },
  });
  return event;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  onZoom.mockClear();
});

afterEach(() => {
  detach?.();
  viewport.remove();
  vi.useRealTimers();
});

describe("graph camera in the DOM", () => {
  it("fits the graph as soon as it is attached", () => {
    mount(false);
    expect(plane.style.transform).toMatch(FIT);
    expect(label.textContent).toBe("100%");
  });

  it("glides to a new zoom, and settles", () => {
    const camera = mount(false);
    camera.zoomBy(2);
    // The label answers at once; the plane follows frame by frame.
    expect(label.textContent).toBe("120%");
    expect(onZoom).toHaveBeenLastCalledWith(120);
    expect(plane.style.transform).toContain("scale(0.5)");
    vi.advanceTimersByTime(1500);
    expect(plane.style.transform).toContain("scale(0.6)");
  });

  it("stops its loop once everything has settled", () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const camera = mount(false);
    camera.zoomBy(1);
    vi.advanceTimersByTime(1500);
    const settled = plane.style.transform;
    vi.advanceTimersByTime(1500);
    expect(plane.style.transform).toBe(settled);
    expect(vi.getTimerCount()).toBe(0);
    cancel.mockRestore();
  });

  it("jumps instead of gliding with reduced motion", () => {
    const camera = mount(true);
    camera.zoomBy(2);
    expect(plane.style.transform).toContain("scale(0.6)");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("zooms with the wheel around the pointer and keeps the page from scrolling", () => {
    mount(true);
    const wheel = new WheelEvent("wheel", {
      deltaY: -200,
      clientX: 250,
      clientY: 200,
      cancelable: true,
    });
    viewport.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(Number.parseInt(label.textContent ?? "", 10)).toBeGreaterThan(100);
  });

  it("pans with a drag and shows the whole graph again on a double click", () => {
    mount(true);
    viewport.dispatchEvent(pointer("pointerdown", { x: 100, y: 100 }));
    expect(viewport.dataset.dragging).toBe("true");
    viewport.dispatchEvent(pointer("pointermove", { x: 60, y: 80 }));
    expect(plane.style.transform).toMatch(/^translate3d\(-40px, 80px, 0(px)?\) scale\(0\.5\)$/);
    viewport.dispatchEvent(pointer("pointerup", { x: 60, y: 80 }));
    expect(viewport.dataset.dragging).toBeUndefined();

    viewport.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(plane.style.transform).toMatch(FIT);
  });

  it("leaves a drag that starts on a button to the button", () => {
    mount(true);
    const button = document.createElement("button");
    plane.append(button);
    button.dispatchEvent(pointer("pointerdown", { x: 100, y: 100 }));
    expect(viewport.dataset.dragging).toBeUndefined();
  });

  it("stops listening and cancels its loop when detached", () => {
    const camera = mount(false);
    camera.zoomBy(1);
    detach?.();
    detach = undefined;
    expect(vi.getTimerCount()).toBe(0);
    const wheel = new WheelEvent("wheel", { deltaY: -200, cancelable: true });
    viewport.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
  });
});
