/**
 * Public, unauthenticated Google Ads Transparency Center suggestions and advertiser details.
 * POST /anji/_/rpc/SearchService/SearchSuggestions — no region field 7 (it 400s).
 * Filter advertisers by country (BR) after the fact.
 * POST /anji/_/rpc/LookupService/GetAdvertiserById returns the verified legal name,
 * country of registration, and sometimes a website or tax id (CNPJ) for a given AR… id.
 */
export const GOOGLE_ADS_SUGGESTIONS_URL =
  "https://adstransparency.google.com/anji/_/rpc/SearchService/SearchSuggestions?authuser=";

export const GOOGLE_ADS_ADVERTISER_URL =
  "https://adstransparency.google.com/anji/_/rpc/LookupService/GetAdvertiserById?authuser=";

export type GoogleAdsAdvertiser = {
  name: string;
  country?: string;
  advertiserId?: string;
  legalName?: string;
  website?: string;
  cnpj?: string;
  city?: string;
  state?: string;
};

export function googleAdsSuggestionsBody(keyword: string, count = 15): string {
  return new URLSearchParams({
    "f.req": JSON.stringify({ "1": keyword, "2": count, "3": count, "5": { "1": 1 } }),
  }).toString();
}

export function googleAdsAdvertiserBody(advertiserId: string): string {
  return new URLSearchParams({
    "f.req": JSON.stringify({ "1": advertiserId }),
  }).toString();
}

function stripXssi(text: string): string {
  return text.replace(/^\)\]\}'\s*/u, "").trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const COUNTRY = /^[A-Z]{2}$/;
const ADVERTISER_ID = /^AR\d+$/;
const CNPJ_IN_TEXT = /(?<!\d)(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})(?!\d)/;

/** 14-digit CNPJ found in a legal name or advertiser-detail field. */
export function cnpjDigitsOf(text?: string): string | undefined {
  if (!text) return undefined;
  const match = text.match(CNPJ_IN_TEXT);
  if (!match) return undefined;
  const digits = (match[1] ?? "").replace(/\D/g, "");
  return digits.length === 14 ? digits : undefined;
}

export function isGoogleAdvertiserId(value: unknown): value is string {
  return typeof value === "string" && ADVERTISER_ID.test(value);
}

function advertiserIdOf(row: Record<string, unknown>): string | undefined {
  for (const candidate of [row["2"], row["4"], row.advertiserId, row.id, row.advertiser_id]) {
    const value = asString(candidate);
    if (isGoogleAdvertiserId(value)) return value;
  }
  return undefined;
}

function pushAdvertiser(found: GoogleAdsAdvertiser[], seen: Set<string>, row: GoogleAdsAdvertiser) {
  const key = (row.advertiserId ?? row.name).toLocaleLowerCase("pt-BR");
  if (!key || seen.has(key)) return;
  seen.add(key);
  found.push(row);
}

function countryOf(row: Record<string, unknown>): string | undefined {
  for (const candidate of [
    row["3"],
    row["2"],
    row.country,
    row.region,
    row.countryCode,
    row.country_code,
  ]) {
    const value = asString(candidate)?.toUpperCase();
    if (value && COUNTRY.test(value)) return value;
  }
  return undefined;
}

/**
 * Reads advertiser names and ISO countries out of the SearchSuggestions protobuf-JSON
 * payload, which may arrive as numbered objects
 * (`{"1": name, "2": "AR…", "3": "BR"}` or `{ "1": { "1": name, "2": "AR…", "3": "BR" } }`)
 * or nested arrays.
 */
export function advertisersFromSearchSuggestions(
  payload: unknown,
  country?: string,
): GoogleAdsAdvertiser[] {
  const wanted = country?.trim().toUpperCase();
  const found: GoogleAdsAdvertiser[] = [];
  const seen = new Set<string>();

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      const name = asString(node[0]) ?? asString(node[1]);
      const countryCode = [node[1], node[2], node[3]]
        .map(asString)
        .find((item) => item && COUNTRY.test(item));
      const advertiserId = [node[1], node[2], node[3]]
        .map(asString)
        .find((item) => item && ADVERTISER_ID.test(item));
      if (name && !COUNTRY.test(name) && !ADVERTISER_ID.test(name) && name.length >= 3) {
        pushAdvertiser(found, seen, {
          name,
          ...(countryCode ? { country: countryCode } : {}),
          ...(advertiserId ? { advertiserId } : {}),
        });
      }
      for (const item of node) visit(item);
      return;
    }
    const row = asRecord(node);
    if (!row) return;
    const name = asString(row["1"]) ?? asString(row.name) ?? asString(row.advertiserName);
    const iso = countryOf(row);
    const advertiserId = advertiserIdOf(row);
    if (
      name &&
      name.length >= 3 &&
      !COUNTRY.test(name) &&
      !ADVERTISER_ID.test(name) &&
      !/^https?:/i.test(name)
    ) {
      pushAdvertiser(found, seen, {
        name,
        ...(iso ? { country: iso } : {}),
        ...(advertiserId ? { advertiserId } : {}),
      });
    }
    for (const value of Object.values(row)) visit(value);
  };

  visit(payload);
  return wanted ? found.filter((row) => !row.country || row.country === wanted) : found;
}

function collectStrings(node: unknown, into: string[], depth = 0): void {
  if (depth > 8) return;
  if (typeof node === "string" && node.trim()) {
    into.push(node.trim());
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, into, depth + 1);
    return;
  }
  const row = asRecord(node);
  if (!row) return;
  for (const value of Object.values(row)) collectStrings(value, into, depth + 1);
}

/**
 * Reads the verified legal name, country, website and CNPJ (when present) from a
 * GetAdvertiserById protobuf-JSON payload.
 */
export function detailsFromAdvertiserLookup(
  payload: unknown,
  advertiserId: string,
): GoogleAdsAdvertiser | undefined {
  const root = asRecord(payload);
  if (!root || Object.keys(root).length === 0) return undefined;
  const inner = asRecord(root["1"]) ?? root;
  const name =
    asString(inner["2"]) ??
    asString(inner.name) ??
    asString(inner.advertiserName) ??
    asString(root.name);
  const legalName =
    asString(inner.legalName) ??
    asString(inner.legal_name) ??
    asString(inner["4"]) ??
    asString(asRecord(inner["4"])?.["1"]) ??
    asString(inner["5"]) ??
    asString(asRecord(inner["5"])?.["1"]);
  const country = countryOf(inner) ?? countryOf(root);
  const strings: string[] = [];
  collectStrings(payload, strings);
  const website = strings.find(
    (value) => /^https?:\/\//i.test(value) && !/adstransparency\.google\.com/i.test(value),
  );
  const cnpj =
    cnpjDigitsOf(
      asString(inner.cnpj) ?? asString(inner.taxId) ?? asString(inner.tax_id) ?? legalName,
    ) ?? strings.map(cnpjDigitsOf).find((value) => value !== undefined);
  const city = asString(inner.city) ?? asString(asRecord(inner.location)?.city);
  const state = asString(inner.state) ?? asString(asRecord(inner.location)?.state);
  if (!name && !legalName && !cnpj && !website) return undefined;
  return {
    name: legalName || name || advertiserId,
    advertiserId,
    ...(name && legalName && name !== legalName ? { legalName } : legalName ? { legalName } : {}),
    ...(country ? { country } : {}),
    ...(website ? { website } : {}),
    ...(cnpj ? { cnpj } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
  };
}

function parseRpcPayload(text: string): unknown {
  const body = stripXssi(text);
  return JSON.parse(body) as unknown;
}

function transparencyHeaders(advertiserId?: string): Record<string, string> {
  return {
    "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
    accept: "*/*",
    origin: "https://adstransparency.google.com",
    referer: advertiserId
      ? `https://adstransparency.google.com/advertiser/${advertiserId}?region=BR`
      : "https://adstransparency.google.com/?region=BR",
    "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
  };
}

export const GOOGLE_ADS_CACHE_TTL_MS = 30 * 60 * 1000;
const GOOGLE_ADS_NEGATIVE_TTL_MS = 60 * 1000;
const GOOGLE_ADS_MAX_ATTEMPTS = 4;

type CacheEntry<T> = { expiresAt: number; value?: T; error?: string };
const suggestionsCache = new Map<string, CacheEntry<GoogleAdsAdvertiser[]>>();
const advertiserCache = new Map<string, CacheEntry<GoogleAdsAdvertiser | undefined>>();

export function clearGoogleAdsTransparencyCache(): void {
  suggestionsCache.clear();
  advertiserCache.clear();
}

function readCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  now: number,
): CacheEntry<T> | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    cache.delete(key);
    return undefined;
  }
  return entry;
}

function writeCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  now: number,
  ttlMs: number,
  value?: T,
  error?: string,
): void {
  cache.set(key, { expiresAt: now + ttlMs, ...(error ? { error } : { value }) });
}

function retryAfterMs(
  response: { headers?: { get?(name: string): string | null } },
  attempt: number,
): number {
  const raw = response.headers?.get?.("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0)
      return Math.min(8_000, Math.max(200, seconds * 1000));
  }
  return Math.min(8_000, 400 * 2 ** attempt);
}

const defaultDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type TransparencyResponse = {
  ok: boolean;
  status?: number;
  headers?: { get?(name: string): string | null };
  text: () => Promise<string>;
};

async function fetchTransparencyWithBackoff(input: {
  fetchImpl: typeof fetch;
  url: string;
  init: RequestInit;
  delay?: (ms: number) => Promise<void>;
}): Promise<TransparencyResponse> {
  const delay = input.delay ?? defaultDelay;
  let last: TransparencyResponse | undefined;
  for (let attempt = 0; attempt < GOOGLE_ADS_MAX_ATTEMPTS; attempt += 1) {
    const response = (await input.fetchImpl(input.url, input.init)) as TransparencyResponse;
    last = response;
    if (response.ok) return response;
    const status = response.status;
    if (status !== 429 && status !== 503) return response;
    if (attempt + 1 >= GOOGLE_ADS_MAX_ATTEMPTS) return response;
    await delay(retryAfterMs(response, attempt));
  }
  return last ?? { ok: false, status: 429, text: async () => "" };
}

export async function searchGoogleAdsSuggestions(input: {
  keyword: string;
  country?: string;
  count?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<GoogleAdsAdvertiser[]> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const now = (input.now ?? Date.now)();
  const count = input.count ?? 15;
  const country = input.country ?? "BR";
  const cacheKey = `${country}:${input.keyword}:${count}`;
  const cached = readCache(suggestionsCache, cacheKey, now);
  if (cached?.error) throw new Error(cached.error);
  if (cached && "value" in cached) return cached.value ?? [];

  const response = await fetchTransparencyWithBackoff({
    fetchImpl,
    url: GOOGLE_ADS_SUGGESTIONS_URL,
    init: {
      method: "POST",
      headers: transparencyHeaders(),
      body: googleAdsSuggestionsBody(input.keyword, count),
      signal: input.signal,
    },
    ...(input.delay ? { delay: input.delay } : {}),
  });
  if (!response.ok) {
    const error = `google_ads_transparency_${response.status ?? "error"}`;
    if (response.status === 429 || response.status === 503) {
      writeCache(suggestionsCache, cacheKey, now, GOOGLE_ADS_NEGATIVE_TTL_MS, undefined, error);
    }
    throw new Error(error);
  }
  const text = await response.text();
  let payload: unknown = text;
  try {
    payload = parseRpcPayload(text);
  } catch {
    throw new Error("google_ads_transparency_invalid");
  }
  const rows = advertisersFromSearchSuggestions(payload, country);
  writeCache(suggestionsCache, cacheKey, now, GOOGLE_ADS_CACHE_TTL_MS, rows);
  return rows;
}

/** Looks up the verified legal name / CNPJ / website for one Transparency advertiser id. */
export async function lookupGoogleAdvertiserById(input: {
  advertiserId: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<GoogleAdsAdvertiser | undefined> {
  const advertiserId = input.advertiserId.trim();
  if (!isGoogleAdvertiserId(advertiserId)) return undefined;
  const fetchImpl = input.fetchImpl ?? fetch;
  const now = (input.now ?? Date.now)();
  const cached = readCache(advertiserCache, advertiserId, now);
  if (cached) return cached.value;

  const response = await fetchTransparencyWithBackoff({
    fetchImpl,
    url: GOOGLE_ADS_ADVERTISER_URL,
    init: {
      method: "POST",
      headers: transparencyHeaders(advertiserId),
      body: googleAdsAdvertiserBody(advertiserId),
      signal: input.signal,
    },
    ...(input.delay ? { delay: input.delay } : {}),
  });
  if (!response.ok) {
    if (response.status === 429 || response.status === 503) {
      writeCache(advertiserCache, advertiserId, now, GOOGLE_ADS_NEGATIVE_TTL_MS, undefined);
    }
    return undefined;
  }
  const text = await response.text();
  try {
    const details = detailsFromAdvertiserLookup(parseRpcPayload(text), advertiserId);
    writeCache(advertiserCache, advertiserId, now, GOOGLE_ADS_CACHE_TTL_MS, details);
    return details;
  } catch {
    return undefined;
  }
}

export function mergeGoogleAdvertiser(
  base: GoogleAdsAdvertiser,
  details?: GoogleAdsAdvertiser,
): GoogleAdsAdvertiser {
  if (!details) return base;
  return {
    ...base,
    name: details.name || base.name,
    ...(details.legalName || (details.name && details.name !== base.name)
      ? { legalName: details.legalName ?? details.name }
      : base.legalName
        ? { legalName: base.legalName }
        : {}),
    ...((details.country ?? base.country) ? { country: details.country ?? base.country } : {}),
    advertiserId: details.advertiserId ?? base.advertiserId,
    ...((details.website ?? base.website) ? { website: details.website ?? base.website } : {}),
    ...((details.cnpj ?? base.cnpj) ? { cnpj: details.cnpj ?? base.cnpj } : {}),
    ...((details.city ?? base.city) ? { city: details.city ?? base.city } : {}),
    ...((details.state ?? base.state) ? { state: details.state ?? base.state } : {}),
  };
}
