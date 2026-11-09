import { describe, expect, it, vi } from "vitest";
import { GeocodedPostalCode, NominatimGeocoder, type PointGeocoder } from "./geocoder.js";
import type { PostalCodeProvider } from "./postal-code.js";

const hit = (lat: string, lon: string) =>
  new Response(JSON.stringify([{ lat, lon, display_name: "x" }]));
const miss = () => new Response("[]");

function geocoder(fetcher: typeof fetch, over: { sleep?: (ms: number) => Promise<void> } = {}) {
  return new NominatimGeocoder({
    fetcher,
    baseUrl: "https://nominatim.example/search",
    sleep: over.sleep ?? (async () => {}),
    now: () => 0,
  });
}

const queryOf = (fetcher: { mock: { calls: unknown[][] } }, call = 0) =>
  new URL(String(fetcher.mock.calls[call]?.[0])).searchParams;

describe("NominatimGeocoder", () => {
  it("looks for the street with its number in the city, and answers the point", async () => {
    const fetcher = vi.fn(async () => hit("-23.4898506", "-46.6262494"));
    const point = await geocoder(fetcher as never).locate({
      street: "Rua Voluntários da Pátria",
      number: "1000",
      city: "São Paulo",
      state: "SP",
      postalCode: "02011000",
    });
    expect(point).toEqual({ latitude: -23.4898506, longitude: -46.6262494 });
    const query = queryOf(fetcher);
    expect(query.get("street")).toBe("1000 Rua Voluntários da Pátria");
    expect(query.get("city")).toBe("São Paulo");
    expect(query.get("state")).toBe("SP");
    expect(query.get("country")).toBe("Brazil");
    expect(query.get("format")).toBe("jsonv2");
    expect(query.get("limit")).toBe("1");
    const init = (
      fetcher.mock.calls as unknown as Array<[unknown, { headers: Record<string, string> }]>
    )[0]?.[1];
    if (!init) throw new Error("the service was not asked");
    expect(init.headers["user-agent"]).toContain("Althius");
  });

  it("goes down to the street without its number, then to the postal code, until something answers", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(miss())
      .mockResolvedValueOnce(miss())
      .mockResolvedValueOnce(hit("-23.5161", "-46.6273"));
    const point = await geocoder(fetcher as never).locate({
      street: "Rua Sem Número",
      number: "5",
      city: "São Paulo",
      state: "SP",
      postalCode: "02011000",
    });
    expect(point).toEqual({ latitude: -23.5161, longitude: -46.6273 });
    expect(queryOf(fetcher, 1).get("street")).toBe("Rua Sem Número");
    expect(queryOf(fetcher, 2).get("postalcode")).toBe("02011-000");
    expect(queryOf(fetcher, 2).get("street")).toBeNull();
  });

  it("answers null when nothing is found, and when it has nothing to look for", async () => {
    const fetcher = vi.fn(async () => miss());
    expect(
      await geocoder(fetcher as never).locate({ street: "Rua X", city: "Cidade", state: "SP" }),
    ).toBeNull();
    const none = vi.fn();
    expect(await geocoder(none as never).locate({})).toBeNull();
    expect(none).not.toHaveBeenCalled();
  });

  it("asks once for the same address", async () => {
    const fetcher = vi.fn(async () => hit("-23.5", "-46.6"));
    const lookup = geocoder(fetcher as never);
    const address = { street: "Rua A", city: "São Paulo", state: "SP" };
    await lookup.locate(address);
    await lookup.locate(address);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("waits between two requests, as the service asks", async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const lookup = new NominatimGeocoder({
      fetcher: vi.fn(async () => miss()) as never,
      baseUrl: "https://nominatim.example/search",
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    await lookup.locate({ street: "Rua A", city: "São Paulo", state: "SP" });
    await lookup.locate({ street: "Rua B", city: "São Paulo", state: "SP" });
    expect(sleeps.length).toBeGreaterThan(0);
    expect(sleeps.every((ms) => ms > 0 && ms <= 1_100)).toBe(true);
  });

  it("throws when the service is down, so a caller can tell a miss from a failure", async () => {
    const fetcher = vi.fn(async () => new Response("", { status: 503 }));
    await expect(
      geocoder(fetcher as never).locate({ street: "Rua A", city: "São Paulo", state: "SP" }),
    ).rejects.toThrow("503");
  });
});

describe("GeocodedPostalCode", () => {
  const cityCentre = {
    street: "Rua Voluntários da Pátria",
    district: "Santana",
    city: "São Paulo",
    state: "SP",
    // What the CEP service gives for every CEP of the city: the middle of the city.
    latitude: -23.5475,
    longitude: -46.63611,
    postalCode: "02011000",
    country: "BR" as const,
    source: "postal_code" as const,
  };
  const inner = (found: object | null = cityCentre): PostalCodeProvider => ({
    lookup: vi.fn(async () => found as never),
  });

  it("puts the street's own point where the service gave the city's centre", async () => {
    const locate = vi.fn(async () => ({ latitude: -23.4898, longitude: -46.6262 }));
    const found = await new GeocodedPostalCode(inner(), { locate }).lookup("02011000", {
      number: "1000",
    });
    expect(found).toMatchObject({
      street: "Rua Voluntários da Pátria",
      city: "São Paulo",
      latitude: -23.4898,
      longitude: -46.6262,
    });
    expect(locate).toHaveBeenCalledWith(
      expect.objectContaining({
        street: "Rua Voluntários da Pátria",
        number: "1000",
        city: "São Paulo",
        state: "SP",
        postalCode: "02011000",
      }),
    );
  });

  it("leaves the company off the map rather than on the city's centre when no point is found", async () => {
    const none: PointGeocoder = { locate: vi.fn(async () => null) };
    const found = await new GeocodedPostalCode(inner(), none).lookup("02011000");
    expect(found).toMatchObject({ street: "Rua Voluntários da Pátria", city: "São Paulo" });
    expect(found).not.toHaveProperty("latitude");
    expect(found).not.toHaveProperty("longitude");
    const down: PointGeocoder = {
      locate: vi.fn(async () => {
        throw new Error("down");
      }),
    };
    expect(await new GeocodedPostalCode(inner(), down).lookup("02011000")).not.toHaveProperty(
      "latitude",
    );
  });

  it("answers null for a CEP the service does not know", async () => {
    const locate = vi.fn();
    expect(await new GeocodedPostalCode(inner(null), { locate }).lookup("00000000")).toBeNull();
    expect(locate).not.toHaveBeenCalled();
  });
});
