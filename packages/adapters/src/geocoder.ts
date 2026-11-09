import type { AccountLocation } from "@althius/contracts";
import {
  BrasilApiPostalCode,
  FallbackPostalCode,
  type PostalCodeProvider,
  ViaCepPostalCode,
} from "./postal-code.js";

/** What is known of where a place is, to find the point on the map where it stands. */
export type GeocodeAddress = {
  street?: string | undefined;
  number?: string | undefined;
  district?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  postalCode?: string | undefined;
};

/** Finds the point of an address. Null when the service knows none; a service that is down throws. */
export interface PointGeocoder {
  locate(address: GeocodeAddress): Promise<{ latitude: number; longitude: number } | null>;
}

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
/** The public service asks for at most one request a second. */
const MIN_INTERVAL_MS = 1_100;
const CACHE_LIMIT = 500;

function coordinate(value: unknown): number | undefined {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

/** "02011000" → "02011-000", the way the service writes a CEP. */
function dashed(postalCode: string): string {
  const digits = postalCode.replace(/\D/g, "");
  return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

/**
 * OpenStreetMap's public search. It finds the street, and the number when the street has it, which a CEP service's
 * single point per city never does. No key; it is asked once for the same address, and one request a second.
 */
export class NominatimGeocoder implements PointGeocoder {
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly cache = new Map<string, { latitude: number; longitude: number } | null>();
  private lastAt = Number.NEGATIVE_INFINITY;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    options: {
      fetcher?: typeof fetch;
      baseUrl?: string;
      sleep?: (ms: number) => Promise<void>;
      now?: () => number;
    } = {},
  ) {
    this.fetcher = options.fetcher ?? fetch;
    this.baseUrl = options.baseUrl ?? NOMINATIM;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
  }

  async locate(address: GeocodeAddress) {
    const city = address.city?.trim();
    const state = address.state?.trim();
    const street = address.street?.trim();
    const number = address.number?.trim();
    const where = { ...(city ? { city } : {}), ...(state ? { state } : {}), country: "Brazil" };
    // From the most exact question to the least: the street with its number, the street, the CEP.
    const questions: Array<Record<string, string>> = [
      ...(street && number && city ? [{ street: `${number} ${street}`, ...where }] : []),
      ...(street && city ? [{ street, ...where }] : []),
      ...(address.postalCode?.replace(/\D/g, "").length === 8
        ? [{ postalcode: dashed(address.postalCode), country: "Brazil" }]
        : []),
    ];
    for (const question of questions) {
      const point = await this.ask(question);
      if (point) return point;
    }
    return null;
  }

  private ask(question: Record<string, string>) {
    const key = JSON.stringify(question);
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key) ?? null);
    // One request at a time, spaced, whoever is asking.
    const run = this.queue.then(async () => {
      const wait = this.lastAt + MIN_INTERVAL_MS - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastAt = this.now();
      return this.fetchPoint(question, key);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async fetchPoint(question: Record<string, string>, key: string) {
    const url = new URL(this.baseUrl);
    for (const [name, value] of Object.entries({ ...question, format: "jsonv2", limit: "1" })) {
      url.searchParams.set(name, value);
    }
    const response = await this.fetcher(url, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
    if (!response.ok) {
      throw Object.assign(new Error(`The map search answered ${response.status}.`), {
        status: response.status,
      });
    }
    const rows = (await response.json()) as Array<Record<string, unknown>>;
    const latitude = coordinate(rows[0]?.lat);
    const longitude = coordinate(rows[0]?.lon);
    const point =
      latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null;
    if (this.cache.size >= CACHE_LIMIT) this.cache.clear();
    this.cache.set(key, point);
    return point;
  }
}

/**
 * A CEP's address with the point of its street. The CEP service gives the same point for every CEP of a city, the
 * middle of it, so its point is not kept: a company is put where its street is, or left off the map when that is not
 * found, and never on the middle of the city.
 */
export class GeocodedPostalCode implements PostalCodeProvider {
  constructor(
    private readonly postalCodes: PostalCodeProvider,
    private readonly geocoder: PointGeocoder,
  ) {}

  async lookup(
    postalCode: string,
    hint?: { number?: string | undefined },
  ): Promise<Partial<AccountLocation> | null> {
    const found = await this.postalCodes.lookup(postalCode, hint);
    if (!found) return null;
    const { latitude: _city, longitude: _centre, ...address } = found;
    const point = await this.geocoder
      .locate({
        street: address.street,
        number: hint?.number,
        district: address.district,
        city: address.city,
        state: address.state,
        postalCode,
      })
      .catch(() => null);
    return point ? { ...address, ...point } : address;
  }
}

/** The postal code lookup the product uses: two public CEP services, and the point of the street from the map. */
export function defaultPostalCodes(): PostalCodeProvider {
  return new GeocodedPostalCode(
    new FallbackPostalCode(new BrasilApiPostalCode(), new ViaCepPostalCode()),
    new NominatimGeocoder(),
  );
}
