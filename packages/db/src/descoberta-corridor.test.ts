import { describe, expect, it } from "vitest";
import { densifyPath, distanceToPathKm, saoPauloMonthWindow } from "./descoberta-base.js";

describe("descoberta corridor helpers", () => {
  const path: [number, number][] = [
    [-46.6333, -23.5505],
    [-46.6333, -23.4505],
  ];

  it("measures distance to a route segment, not only to its ends", () => {
    // ~1 km east of the middle of a north-south segment.
    const km = distanceToPathKm(-23.5005, -46.6235, path);
    expect(km).toBeGreaterThan(0.9);
    expect(km).toBeLessThan(1.1);
  });

  it("densifies a path without exceeding the vertex cap", () => {
    const { vertices, spacingKm } = densifyPath(path, 0.5);
    expect(vertices[0]).toEqual(path[0]);
    expect(vertices[vertices.length - 1]).toEqual(path[1]);
    expect(spacingKm).toBeCloseTo(0.5, 5);
    expect(vertices.length).toBeGreaterThan(20);
    const long = densifyPath(
      [
        [-46.6, -23.5],
        [-38.5, -12.9],
      ],
      0.5,
      600,
    );
    expect(long.vertices.length).toBeLessThanOrEqual(602);
  });

  it("counts the list quota by the São Paulo calendar month", () => {
    // 2026-12-01 01:00 UTC is still 30 Nov in São Paulo.
    const late = saoPauloMonthWindow(new Date("2026-12-01T01:00:00Z"));
    expect(late.start.toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(late.next.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    const early = saoPauloMonthWindow(new Date("2026-12-01T04:00:00Z"));
    expect(early.start.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });
});
