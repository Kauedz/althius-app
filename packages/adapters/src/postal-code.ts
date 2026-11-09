import type { AccountLocation } from "@althius/contracts";

/** Looks a Brazilian postal code (CEP) up in a public service. */
export interface PostalCodeProvider {
  /**
   * The address of the CEP, or null when the service knows none. Network and server failures throw. `hint` is what the
   * caller already knows of the place, such as the street number, for a lookup that finds the point.
   */
  lookup(
    postalCode: string,
    hint?: { number?: string | undefined },
  ): Promise<Partial<AccountLocation> | null>;
}

const BRASIL_API = "https://brasilapi.com.br/api/cep/v2/";
const VIA_CEP = "https://viacep.com.br/ws/";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function coordinate(value: unknown): number | undefined {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

function failure(status: number): Error {
  // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
  return Object.assign(new Error(`The postal code service answered ${status}.`), { status });
}

/** Keeps only the parts a service actually answered. */
function only(parts: Partial<AccountLocation>): Partial<AccountLocation> {
  return Object.fromEntries(
    Object.entries(parts).filter(([, value]) => value !== undefined),
  ) as Partial<AccountLocation>;
}

/** BrasilAPI, which also gives a point for many CEPs. No key. */
export class BrasilApiPostalCode implements PostalCodeProvider {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async lookup(postalCode: string): Promise<Partial<AccountLocation> | null> {
    const response = await this.fetcher(`${BRASIL_API}${postalCode}`, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    if (response.status === 404 || response.status === 400) return null;
    if (!response.ok) throw failure(response.status);
    const body = (await response.json()) as Record<string, unknown>;
    const point = (body.location as { coordinates?: Record<string, unknown> } | undefined)
      ?.coordinates;
    const latitude = coordinate(point?.latitude);
    const longitude = coordinate(point?.longitude);
    const found = only({
      street: text(body.street),
      district: text(body.neighborhood),
      city: text(body.city),
      state: text(body.state),
      ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
    });
    return Object.keys(found).length > 0
      ? { ...found, postalCode, country: "BR", source: "postal_code" }
      : null;
  }
}

/** ViaCEP, a second public service for the same lookup, without points. No key. */
export class ViaCepPostalCode implements PostalCodeProvider {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async lookup(postalCode: string): Promise<Partial<AccountLocation> | null> {
    const response = await this.fetcher(`${VIA_CEP}${postalCode}/json/`, {
      headers: { accept: "application/json", "user-agent": "Althius/1.0" },
    });
    if (response.status === 400) return null;
    if (!response.ok) throw failure(response.status);
    const body = (await response.json()) as Record<string, unknown>;
    if (body.erro) return null;
    const found = only({
      street: text(body.logradouro),
      district: text(body.bairro),
      city: text(body.localidade),
      state: text(body.uf),
    });
    return Object.keys(found).length > 0
      ? { ...found, postalCode, country: "BR", source: "postal_code" }
      : null;
  }
}

/** Asks the second service only when the first is down, never when it simply knows no such CEP. */
export class FallbackPostalCode implements PostalCodeProvider {
  constructor(
    private readonly first: PostalCodeProvider,
    private readonly second: PostalCodeProvider,
  ) {}

  lookup(
    postalCode: string,
    hint?: { number?: string | undefined },
  ): Promise<Partial<AccountLocation> | null> {
    return this.first.lookup(postalCode, hint).catch(() => this.second.lookup(postalCode, hint));
  }
}
