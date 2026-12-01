import { describe, expect, it } from "vitest";
import { NO_FILTERS } from "../../../lib/discovery/filters";
import { createDevMockDescobertaMapAdapter } from "./dev-mock";
import {
  buildBrazilStatesGeoJson,
  buildCircleGeoJson,
  choroplethBandFor,
  computeChoroplethBands,
  distancePointToPolylineKm,
  formatCnpj,
  formatCompactCount,
  formatDistanceKm,
  formatDurationSeconds,
  groupCompaniesByCoordinate,
  parseBrazilStatePathToPolygons,
  pointInPolygon,
  polygonBBox,
  polylineCorridorBBox,
  stateCenterLngLat,
  zoomTierFor,
} from "./geo";
import { discoveryFiltersToCompanyBaseFilter } from "./types";

describe("descoberta/mapa geo utilities", () => {
  it("parses IBGE Brazil state paths into closed WGS84 polygons", () => {
    const counts = new Map([
      ["SP", 88_840],
      ["RJ", 27_910],
    ]);
    const bands = computeChoroplethBands(88_840);
    const geo = buildBrazilStatesGeoJson(counts, bands);
    expect(geo.features).toHaveLength(27);

    const sp = geo.features.find((f) => f.properties.code === "SP");
    expect(sp).toBeDefined();
    expect(sp?.properties.count).toBe(88_840);
    expect(sp?.properties.band).toBe(5);
    expect(sp?.geometry.coordinates.length).toBeGreaterThanOrEqual(1);
    const ring = sp!.geometry.coordinates[0]![0]!;
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    // SP lies roughly around [-53..-44, -25..-19]
    const [lng, lat] = ring[0]!;
    expect(lng).toBeLessThan(-40);
    expect(lng).toBeGreaterThan(-55);
    expect(lat).toBeLessThan(-18);
    expect(lat).toBeGreaterThan(-26);
  });

  it("handles SVG multi-subpath states with horizontal/vertical commands", () => {
    const polys = parseBrazilStatePathToPolygons("M-46000,-23000l1000,0v-1000h-1000Z");
    expect(polys).toHaveLength(1);
    expect(polys[0]![0]).toEqual([
      [-46, -23],
      [-45, -23],
      [-45, -24],
      [-46, -24],
      [-46, -23],
    ]);
  });

  it("returns WGS84 centers for Brazilian states", () => {
    const sp = stateCenterLngLat("SP");
    expect(sp).not.toBeNull();
    expect(sp![0]).toBeCloseTo(-48.396, 2);
    expect(sp![1]).toBeCloseTo(-22.3, 2);
    expect(stateCenterLngLat("XX")).toBeNull();
  });

  it("formats compact Portuguese counts matching Driva style", () => {
    expect(formatCompactCount(450)).toBe("450");
    expect(formatCompactCount(88_840)).toBe("88,8 mil");
    expect(formatCompactCount(1_250_000)).toBe("1,3 mi");
    expect(formatCompactCount(2_000_000)).toBe("2 mi");
  });

  it("computes strictly increasing choropleth bands and maps counts cleanly", () => {
    const bands = computeChoroplethBands(100_000);
    expect(bands).toHaveLength(5);
    for (let i = 1; i < bands.length; i += 1) {
      expect(bands[i]!.min).toBeGreaterThan(bands[i - 1]!.min);
    }
    expect(choroplethBandFor(0, bands)).toBe(0);
    expect(choroplethBandFor(1, bands)).toBe(1);
    expect(choroplethBandFor(100_000, bands)).toBe(5);
  });

  it("never produces duplicate start/end labels on million-scale UF counts", () => {
    for (const maxCount of [50, 88_840, 1_500_000, 7_600_000, 26_500_000]) {
      const bands = computeChoroplethBands(maxCount);
      for (const band of bands.slice(0, 4)) {
        const [start, end] = band.label.split(" – ");
        expect(start).not.toBe(end);
      }
      expect(new Set(bands.map((b) => b.label)).size).toBe(5);
    }
  });

  it("selects zoom tiers and degrades to clusters when points are truncated", () => {
    expect(zoomTierFor(4.2)).toBe("uf");
    expect(zoomTierFor(8.0)).toBe("clusters");
    expect(zoomTierFor(13.0, false)).toBe("points");
    expect(zoomTierFor(13.0, true)).toBe("clusters");
  });

  it("groups multiple companies sharing the same coordinate", async () => {
    const mock = createDevMockDescobertaMapAdapter();
    const res = await mock.mapPoints({
      bbox: { south: -24, north: -23, west: -47, east: -46 },
      limit: 50,
    });
    const groups = groupCompaniesByCoordinate(res.items);
    const shared = groups.find((g) => g.companies.length > 1);
    expect(shared).toBeDefined();
    expect(shared?.companies).toHaveLength(2);
  });

  it("builds a closed geodesic circle polygon for radar overlays", () => {
    const geo = buildCircleGeoJson(-23.5505, -46.6333, 5, 32);
    const ring = geo.features[0]!.geometry.coordinates[0]!;
    expect(ring).toHaveLength(33);
    expect(ring[0]![0]).toBeCloseTo(ring[32]![0]!, 5);
    expect(ring[0]![1]).toBeCloseTo(ring[32]![1]!, 5);
  });

  it("checks point-in-polygon and bounding box for drawn areas", () => {
    const square: [number, number][] = [
      [-47, -24],
      [-46, -24],
      [-46, -23],
      [-47, -23],
    ];
    expect(pointInPolygon(-46.5, -23.5, square)).toBe(true);
    expect(pointInPolygon(-45.5, -23.5, square)).toBe(false);
    expect(polygonBBox(square)).toEqual({ south: -24, north: -23, west: -47, east: -46 });
  });

  it("computes point-to-polyline distance and corridor bbox accurately", () => {
    const line: [number, number][] = [
      [-46.6559, -23.5614],
      [-46.6822, -23.5868],
    ];
    // Point sitting right on the midpoint is ~0 km away.
    const midDist = distancePointToPolylineKm(-23.5741, -46.66905, line);
    expect(midDist).toBeLessThan(0.05);
    // Point ~15 km north is well outside a 2 km corridor.
    const farDist = distancePointToPolylineKm(-23.43, -46.67, line);
    expect(farDist).toBeGreaterThan(10);

    const bbox = polylineCorridorBBox(line, 2);
    expect(bbox).not.toBeNull();
    expect(bbox!.south).toBeLessThan(-23.5868);
    expect(bbox!.north).toBeGreaterThan(-23.5614);
  });

  it("formats CNPJ, distance, and duration cleanly", () => {
    expect(formatCnpj("12345678000195")).toBe("12.345.678/0001-95");
    expect(formatDistanceKm(0.42)).toBe("420 m");
    expect(formatDistanceKm(2.35)).toBe("2,4 km");
    expect(formatDurationSeconds(900)).toBe("15 min");
    expect(formatDurationSeconds(5100)).toBe("1 h 25 min");
  });

  it("converts DiscoveryFilters into CompanyBaseFilter", () => {
    const converted = discoveryFiltersToCompanyBaseFilter({
      ...NO_FILTERS,
      cnaes: ["6920601"],
      cnaeScope: "primary",
      state: "sp",
      simples: "yes",
      mei: "no",
      hasWebsite: true,
      identifiers: "12.345.678/0001-95\nAlfa Contabilidade",
    });
    expect(converted).toEqual({
      cnaes: ["6920601"],
      cnaeScope: "primary",
      states: ["SP"],
      simples: true,
      mei: false,
      hasWebsite: true,
      cnpjs: ["12345678000195"],
      names: ["Alfa Contabilidade"],
    });
  });
});

describe("map fetch area", () => {
  it("grows the viewport to a fixed grid so nearby views share a cache entry", async () => {
    const { snapBBox, POINTS_CELL_DEGREES } = await import("./geo");
    const a = snapBBox(
      { south: -23.561, west: -46.661, north: -23.541, east: -46.631 },
      POINTS_CELL_DEGREES,
    );
    const b = snapBBox(
      { south: -23.558, west: -46.655, north: -23.543, east: -46.64 },
      POINTS_CELL_DEGREES,
    );
    expect(a).toEqual(b);
    expect(a.south).toBeLessThanOrEqual(-23.561);
    expect(a.north).toBeGreaterThanOrEqual(-23.541);
  });
});
