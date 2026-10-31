import { expect, it } from "vitest";
import {
  LOGO_ANTENNA_BULBS,
  LOGO_ANTENNA_PATHS,
  LOGO_BODY_PATH,
  LOGO_EYE,
  LOGO_LEFT_HAND_PATH,
  LOGO_RIGHT_HAND_PATH,
} from "./logo-avatar-art.js";

type Point = [number, number];
type Segment = [Point, Point, Point, Point];

it("keeps the body contour smooth through cubic joins and across its crown", () => {
  const numbers = (part: string) => [...part.matchAll(/-?\d+(?:\.\d+)?/g)].map(([n]) => Number(n));
  const point = (values: number[], offset = 0): Point => [
    values[offset] ?? NaN,
    values[offset + 1] ?? NaN,
  ];
  let start = point(numbers(LOGO_BODY_PATH.split("C")[0] ?? ""));
  const segments = [...LOGO_BODY_PATH.matchAll(/C([^CLHZ]+)/g)].map<Segment>(([, part]) => {
    const values = numbers(part ?? "");
    const points: Segment = [start, point(values), point(values, 2), point(values, 4)];
    start = points[3];
    return points;
  });
  expect(segments.length).toBeLessThanOrEqual(12);
  for (const [index, segment] of segments.entries()) {
    for (const p of segment) expect(p.every(Number.isFinite)).toBe(true);
    const previous = segments[index - 1];
    if (!previous) continue;
    const [, b, c, d] = previous;
    const [e, f, g] = segment;
    for (const axis of [0, 1] as const) {
      // Rounding path coordinates must not create visible kinks.
      expect(Math.abs(3 * (d[axis] - c[axis]) - 3 * (f[axis] - e[axis]))).toBeLessThan(0.01);
      expect(
        Math.abs(6 * (d[axis] - 2 * c[axis] + b[axis]) - 6 * (g[axis] - 2 * f[axis] + e[axis])),
      ).toBeLessThan(0.025);
    }
  }
  for (const [a, b, c, d] of segments)
    for (let step = 0; step <= 50; step++) {
      const t = step / 50;
      const y =
        (1 - t) ** 3 * a[1] +
        3 * (1 - t) ** 2 * t * b[1] +
        3 * (1 - t) * t ** 2 * c[1] +
        t ** 3 * d[1];
      if (y >= 12) continue;
      const velocity = (i: 0 | 1) =>
        3 * (1 - t) ** 2 * (b[i] - a[i]) +
        6 * (1 - t) * t * (c[i] - b[i]) +
        3 * t ** 2 * (d[i] - c[i]);
      const acceleration = (i: 0 | 1) =>
        6 * (1 - t) * (c[i] - 2 * b[i] + a[i]) + 6 * t * (d[i] - 2 * c[i] + b[i]);
      const curvature =
        (velocity(0) * acceleration(1) - velocity(1) * acceleration(0)) /
        Math.hypot(velocity(0), velocity(1)) ** 3;
      // The logo has a broad, convex dome rather than a pointed cap.
      expect(curvature).toBeGreaterThan(0);
      expect(curvature).toBeLessThan(0.08);
    }
});

const pairs = (path: string) => {
  const values = [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map(([n]) => Number(n));
  return {
    xs: values.filter((_, index) => index % 2 === 0),
    ys: values.filter((_, index) => index % 2 === 1),
  };
};

it("leaves room above the head for the antennas", () => {
  expect(Math.min(...pairs(LOGO_BODY_PATH).ys)).toBeGreaterThanOrEqual(12);
});

it("draws two antennas above the head, inside the avatar", () => {
  const headTop = Math.min(...pairs(LOGO_BODY_PATH).ys);
  expect(LOGO_ANTENNA_PATHS).toHaveLength(2);
  expect(LOGO_ANTENNA_BULBS).toHaveLength(2);
  for (const path of LOGO_ANTENNA_PATHS) {
    const { xs, ys } = pairs(path);
    expect(Math.min(...ys)).toBeLessThan(headTop);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(100);
  }
  for (const { cx, cy, r } of LOGO_ANTENNA_BULBS) {
    // The body is drawn 9 units down inside the plate, so a bulb may sit up to 8 above zero.
    expect(cy - r).toBeGreaterThanOrEqual(-8);
    expect(cx - r).toBeGreaterThanOrEqual(0);
    expect(cx + r).toBeLessThanOrEqual(100);
  }
});

it("mirrors the antennas and the eyes around the centre line", () => {
  const [left, right] = LOGO_ANTENNA_BULBS;
  expect(left!.cx + right!.cx).toBe(100);
  expect(LOGO_EYE.xs[0] + LOGO_EYE.xs[1]).toBe(100);
});

it("keeps the hands where the motion tracks expect them", () => {
  expect(LOGO_LEFT_HAND_PATH).toBe("M-2 74C7 68 22 75 26 83C31 93 26 102 19 107H-2Z");
  expect(LOGO_RIGHT_HAND_PATH).toBe("M102 73C92 68 78 75 74 83C69 93 74 102 81 107H102Z");
});

it("gives Orbe big eyes that slant outward and down", () => {
  expect(LOGO_EYE.tilt).toBeGreaterThan(0);
  expect(LOGO_EYE.rx).toBeGreaterThanOrEqual(7);
  expect(LOGO_EYE.ry).toBeGreaterThan(LOGO_EYE.rx);
});

/** The head outline as a polygon: each cubic segment sampled at 24 steps. */
function headPolygon(): Point[] {
  const [first, ...rest] = LOGO_BODY_PATH.replace("Z", "").split("C");
  const numbers = (part: string) => [...part.matchAll(/-?\d+(?:\.\d+)?/g)].map(([n]) => Number(n));
  let start: Point = [numbers(first ?? "")[0] ?? 0, numbers(first ?? "")[1] ?? 0];
  const polygon: Point[] = [start];
  for (const part of rest) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x = 0, y = 0] = numbers(part);
    for (let step = 1; step <= 24; step++) {
      const t = step / 24;
      const u = 1 - t;
      polygon.push([
        u ** 3 * start[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x,
        u ** 3 * start[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y,
      ]);
    }
    start = [x, y];
  }
  return polygon;
}

const inside = (polygon: Point[], [px, py]: Point) => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

// The gaze moves the eyes by up to 10 units sideways and 6 vertically (logo-avatar.css).
const GAZE_REACH = { x: 10, y: 6 };

it("keeps both eyes inside the head through the whole gaze travel", () => {
  const head = headPolygon();
  for (const [index, cx] of LOGO_EYE.xs.entries()) {
    const tilt = ((index === 0 ? LOGO_EYE.tilt : -LOGO_EYE.tilt) * Math.PI) / 180;
    for (const dx of [-GAZE_REACH.x, 0, GAZE_REACH.x])
      for (const dy of [-GAZE_REACH.y, 0, GAZE_REACH.y])
        for (let angle = 0; angle < 16; angle++) {
          const a = (angle * Math.PI) / 8;
          const ex = LOGO_EYE.rx * Math.cos(a);
          const ey = LOGO_EYE.ry * Math.sin(a);
          const point: Point = [
            cx + dx + ex * Math.cos(tilt) - ey * Math.sin(tilt),
            LOGO_EYE.cy + dy + ex * Math.sin(tilt) + ey * Math.cos(tilt),
          ];
          expect(inside(head, point), `eye ${index} at ${dx},${dy}`).toBe(true);
        }
  }
});
