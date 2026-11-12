import { describe, expect, it } from "vitest";
import {
  cameraSettled,
  clampCamera,
  clampGraphZoom,
  fitCamera,
  fitScale,
  frameBox,
  revealPoint,
  screenToWorld,
  smoothStep,
  zoomAt,
  zoomPercent,
} from "./graph-camera";

const world = { width: 1000, height: 400 };
const viewport = { width: 500, height: 400 };

describe("graph camera", () => {
  it("fits the whole plane, centred, and never magnifies it", () => {
    const fit = fitCamera(viewport, world);
    expect(fit.k).toBe(0.5);
    expect(fit.x).toBe(0);
    expect(fit.y).toBe(100);
    expect(fitScale({ width: 5000, height: 5000 }, world)).toBe(1);
    // Before the viewport has a size there is nothing to fit to.
    expect(fitScale({ width: 0, height: 0 }, world)).toBe(1);
  });

  it("reads the zoom as a percentage of the fit, within its limits", () => {
    expect(zoomPercent({ x: 0, y: 0, k: 0.5 }, 0.5)).toBe(100);
    expect(zoomPercent({ x: 0, y: 0, k: 0.75 }, 0.5)).toBe(150);
    expect(clampGraphZoom(10)).toBe(50);
    expect(clampGraphZoom(999)).toBe(200);
  });

  it("zooms around a point and keeps it where it was", () => {
    const fit = 0.5;
    const camera = fitCamera(viewport, world);
    const before = screenToWorld(camera, 120, 180);
    const after = zoomAt(camera, 1.5, 120, 180, fit);
    expect(after.k).toBeCloseTo(0.75);
    const point = screenToWorld(after, 120, 180);
    expect(point.x).toBeCloseTo(before.x);
    expect(point.y).toBeCloseTo(before.y);
    // The zoom stops at 50% and 200% of the fit.
    expect(zoomAt(camera, 100, 0, 0, fit).k).toBeCloseTo(1);
    expect(zoomAt(camera, 0.001, 0, 0, fit).k).toBeCloseTo(0.25);
  });

  it("does not let the plane be dragged out of sight", () => {
    const camera = { x: 0, y: 0, k: 1 };
    const far = clampCamera({ ...camera, x: -99999, y: 99999 }, viewport, world);
    expect(far.x).toBeGreaterThanOrEqual(viewport.width - world.width - 96);
    expect(far.y).toBeLessThanOrEqual(96);
    const fit = fitCamera(viewport, world);
    expect(clampCamera(fit, viewport, world)).toEqual(fit);
  });

  it("frames a box larger than the fit, and the whole plane when the box is nearly all of it", () => {
    const small = frameBox({ x0: 100, y0: 50, x1: 300, y1: 150 }, viewport, world);
    expect(small.k).toBeGreaterThan(fitScale(viewport, world));
    // The box's centre lands in the middle of the viewport.
    const centre = screenToWorld(small, viewport.width / 2, viewport.height / 2);
    expect(centre.x).toBeCloseTo(200, 0);
    expect(centre.y).toBeCloseTo(100, 0);
    const all = frameBox({ x0: 0, y0: 0, x1: 1000, y1: 400 }, viewport, world);
    expect(all).toEqual(fitCamera(viewport, world));
  });

  it("moves the view only as far as it takes to bring a point into sight", () => {
    const camera = { x: 0, y: 0, k: 1 };
    expect(revealPoint(camera, { x: 200, y: 200 }, viewport, 40)).toBe(camera);
    const moved = revealPoint(camera, { x: 700, y: 200 }, viewport, 40);
    expect(moved.x + 700 * moved.k).toBe(viewport.width - 40);
    expect(moved.y).toBe(0);
  });

  it("glides the same way at any frame rate", () => {
    let slow = 0;
    for (let i = 0; i < 4; i++) slow = smoothStep(slow, 100, 50, 110);
    let fast = 0;
    for (let i = 0; i < 20; i++) fast = smoothStep(fast, 100, 10, 110);
    expect(fast).toBeCloseTo(slow, 5);
    expect(slow).toBeGreaterThan(80);
    expect(slow).toBeLessThan(100);
  });

  it("knows when the camera has arrived", () => {
    expect(cameraSettled({ x: 0, y: 0, k: 1 }, { x: 0.01, y: 0, k: 1.0001 })).toBe(true);
    expect(cameraSettled({ x: 0, y: 0, k: 1 }, { x: 1, y: 0, k: 1 })).toBe(false);
  });
});
