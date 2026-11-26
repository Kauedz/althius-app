/**
 * Public, unauthenticated Google Ads Transparency Center suggestions.
 * POST /anji/_/rpc/SearchService/SearchSuggestions — no region field 7 (it 400s).
 * Filter advertisers by country (BR) after the fact.
 */
export const GOOGLE_ADS_SUGGESTIONS_URL =
  "https://adstransparency.google.com/anji/_/rpc/SearchService/SearchSuggestions?authuser=";

export type GoogleAdsAdvertiser = {
  name: string;
  country?: string;
  advertiserId?: string;
};

export function googleAdsSuggestionsBody(keyword: string, count = 15): string {
  return new URLSearchParams({
    "f.req": JSON.stringify({ "1": keyword, "2": count, "3": count, "5": { "1": 1 } }),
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

function pushAdvertiser(found: GoogleAdsAdvertiser[], seen: Set<string>, row: GoogleAdsAdvertiser) {
  const key = row.name.toLocaleLowerCase("pt-BR");
  if (!key || seen.has(key)) return;
  seen.add(key);
  found.push(row);
}

/**
 * Reads advertiser names and ISO countries out of the SearchSuggestions protobuf-JSON
 * payload, which may arrive as numbered objects (`{"1": name, "3": "BR"}`) or nested arrays.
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
      const countryCode = [node[1], node[2], node[3]].map(asString).find((item) => item && COUNTRY.test(item));
      if (name && !COUNTRY.test(name) && name.length >= 3) {
        pushAdvertiser(found, seen, {
          name,
          ...(countryCode ? { country: countryCode } : {}),
          ...(asString(node[2]) && !COUNTRY.test(asString(node[2])!) ? { advertiserId: asString(node[2]) } : {}),
        });
      }
      for (const item of node) visit(item);
      return;
    }
    const row = asRecord(node);
    if (!row) return;
    const name = asString(row["1"]) ?? asString(row.name) ?? asString(row.advertiserName);
    const countryCode =
      asString(row["3"]) ?? asString(row["2"]) ?? asString(row.country) ?? asString(row.region);
    const advertiserId = asString(row["4"]) ?? asString(row.advertiserId);
    if (name && name.length >= 3 && !COUNTRY.test(name) && !/^https?:/i.test(name)) {
      const iso = countryCode && COUNTRY.test(countryCode) ? countryCode : undefined;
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

export async function searchGoogleAdsSuggestions(input: {
  keyword: string;
  country?: string;
  count?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<GoogleAdsAdvertiser[]> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(GOOGLE_ADS_SUGGESTIONS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      accept: "*/*",
    },
    body: googleAdsSuggestionsBody(input.keyword, input.count ?? 15),
    signal: input.signal,
  });
  if (!response.ok) {
    throw new Error(`google_ads_transparency_${response.status}`);
  }
  const text = await response.text();
  let payload: unknown = text;
  try {
    payload = JSON.parse(stripXssi(text));
  } catch {
    throw new Error("google_ads_transparency_invalid");
  }
  return advertisersFromSearchSuggestions(payload, input.country ?? "BR");
}
