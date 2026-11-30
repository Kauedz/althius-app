import type {
  AccountLocation,
  CandidateProfile,
  DataProvider,
  DiscoveryCriteria,
  Evidence,
  TaxRegime,
} from "@althius/contracts";
import {
  BRAZIL_STATES,
  metroPlaceOf,
  normalizeDomain,
  segmentCnaes,
  splitCityPlace,
} from "@althius/contracts";
import { CNAE_SUBCLASSES, cnaeByCode } from "@althius/contracts/cnae-catalog";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { expandJobRoles, jobTitleMatchesRoles } from "./discovery-role-families.js";
import type { CostReport } from "./enrichment.js";
import type { HoldProviderCost } from "./provider-hold.js";

/** A company a search found. Company data only: no person comes out of a discovery search. */
export type FoundCompany = {
  name: string;
  /** Razão social, when the registry or the source gave it. */
  legalName?: string;
  /** Nome fantasia, when the registry or the source gave it. */
  tradeName?: string;
  domain?: string;
  industry?: string;
  description?: string;
  city?: string;
  state?: string;
  country?: string;
  employees?: number;
  taxRegime?: TaxRegime;
  /** The signal that brought it, when the search was for a signal. */
  evidence?: Evidence;
  postings?: number;
  /** The CNPJ, digits only, once the cascade found it. */
  cnpj?: string;
  /** The full address and exact point, when the source gives them (a map listing does). */
  location?: Partial<AccountLocation>;
  /** What the map listing and the registry say: phone, rating, CNAE, size… */
  profile?: CandidateProfile;
};

/** Finds companies that match what a round looks for. A provider answers with what it found; failures throw. */
export interface DiscoveryProvider {
  /** How the source names itself in a run's funnel. */
  name?: string;
  /** `onCost` hears what the search cost, in millionths of a dollar, when the service says. */
  search(
    criteria: DiscoveryCriteria,
    limit: number,
    onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
    /** Whose workspace asks, for providers that search through the workspace's own connections. */
    scope?: SearchScope,
  ): Promise<FoundCompany[]>;
}

/** What a search is being done in, while it goes. */
export type SearchProgress = {
  stage: "map" | "registry" | "scrape" | "match" | "validate";
  place: string;
};

/**
 * Whose workspace asks, and, for a search that looks in steps, where to hand each step's companies as soon as they are
 * confirmed (it answers how many were delivered so far, so the search stops at the number asked) and what it is doing.
 */
export type SearchScope = {
  spaceId: string;
  roundId?: string;
  /** Stops the search when the run is cancelled. */
  signal?: AbortSignal;
  onFound?: (companies: FoundCompany[]) => Promise<number | undefined>;
  onProgress?: (progress: SearchProgress) => Promise<void> | void;
  /** How long the search may keep looking. */
  deadlineMs?: number;
  /** How many companies the person asked for, so a source sizes what it lists by it and not by `limit`. */
  target?: number;
  /** Remaining BRL micros budget cap for this search round / daily tenant quota. */
  maxSpendBrlMicros?: number;
  /** What a paid source of the platform's own cost, in millionths of a US dollar, as it is used. */
  onProviderCost?: (provider: DataProvider, micros: number) => void;
  /**
   * Room under the workspace's monthly ceiling for what the paid services cost. A source that pays a service asks for
   * it before the call and writes the cost down when the call ends; without it no ceiling is applied.
   */
  ceiling?: { organizationId: string; hold: HoldProviderCost };
};

/** What a search gave back at each step, so an empty answer can say where the companies were lost. */
/** Why a company a source listed was left out. */
export type LeftReason =
  | "no_site"
  | "rating"
  | "reviews"
  | "not_in_registry"
  | "size"
  | "simples"
  | "mei"
  | "opened"
  /** The job posting is older than the search's postedWithin. */
  | "posted"
  | "branch"
  | "activity"
  | "place"
  | "known"
  | "closed"
  /** A listing with no usable company name. */
  | "no_name"
  /** A listing outside the place the search asked for. */
  | "not_in_place";

export type SearchStats = {
  returned: number;
  named: number;
  inPlace: number;
  /** How many were left out, by reason, when the source tells. */
  left?: Partial<Record<LeftReason, number>>;
  /** The region the search widened to past the cities named, when it did. */
  widenedTo?: string;
  matchedHigh?: number;
  matchedMedium?: number;
  matchedLow?: number;
  fromCache?: number;
  /** Stable code for why a source returned nothing, so the screen can say so. */
  sourceFailure?: string;
};

/** The most cities (or neighborhoods) one search looks in. */
const MAX_MAP_PLACES = 5;
/** The most CNAEs one search turns into map searches. */
const MAX_MAP_QUERIES = 3;
/** The most map searches one run makes: descriptions times places. */
const MAX_MAP_SEARCHES = 8;
/** The most places one map search gives. */
const MAX_MAP_ROWS = 20;
/** One map search may spend at most this, in US dollars: the cheapest source, never its dearer failovers. */
const MAX_COST_PER_MAP_SEARCH_USD = "0.005";

/** The most job postings one search reads: it is billed per posting, so this is the price dial of a jobs search. */
const MAX_JOB_ROWS = 50;

/** The second jobs source, asked only when the first gave no company: one call per role, at most this many roles. */
const JOB_CARDS_ENDPOINT = "crawl4ai.linkedin.search.jobs";
const MAX_JOB_CARD_ROLES = 3;

/** A call may spend at most this much, in US dollars: the ceiling applies per call (up to 4 calls per search). */
export const MAX_COST_PER_DISCOVERY_USD = "0.04";

type Row = Record<string, unknown>;

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

export const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const first = (...values: unknown[]) =>
  values.map(text).find((value) => value !== undefined);

export function withNumber<K extends string>(key: K, value: number | undefined) {
  return value === undefined ? {} : ({ [key]: value } as Record<K, number>);
}

export function withValue<K extends string>(key: K, value: string | undefined) {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}

/** A date from a source as an ISO instant, or undefined when it is not one. */
export function isoOf(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
}

/** The list of companies in an answer: where the service documents it, or under the names sources commonly use. */
function rowsOf(body: Row | null | undefined): unknown[] | undefined {
  if (!body) return undefined;
  for (const key of ["companies", "results", "data", "items", "organizations"]) {
    if (Array.isArray(body[key])) return body[key] as unknown[];
  }
  return undefined;
}

/**
 * What a call to the data service cost, in millionths of a dollar: the response header first, then what the body says
 * it charged, then the older field. Undefined when none says.
 */
export function costMicrosOf(
  response: Pick<Response, "headers">,
  answer: { _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null },
): number | undefined {
  const candidates = [
    response.headers?.has?.("X-Treg-Cost-Micro") ? response.headers.get("X-Treg-Cost-Micro") : null,
    answer._treg?.charged_micro,
    answer._treg?.cost_micro,
  ];
  for (const value of candidates) {
    if (value == null || value === "") continue;
    const cost = Number(value);
    if (Number.isFinite(cost) && cost >= 0) return Math.round(cost);
  }
  return undefined;
}

/**
 * Job rows as the data service actually returns them: wrapped in output/raw, or at the top as `results` (first source)
 * or `rows` (second source).
 */
export function jobRowsOf(answer: unknown): unknown[] {
  const item = record(answer);
  if (!item) return [];
  const nested = record(item.output) ?? record(item.raw);
  return (
    rowsOf(record(item.output)) ??
    rowsOf(record(item.raw)) ??
    (Array.isArray(item.results) ? item.results : undefined) ??
    (Array.isArray(item.rows) ? item.rows : undefined) ??
    (Array.isArray(nested?.results) ? nested.results : undefined) ??
    (Array.isArray(nested?.rows) ? nested.rows : undefined) ??
    (Array.isArray(nested?.jobs) ? nested.jobs : undefined) ??
    []
  );
}

/**
 * One job posting as a company with its evidence. The posting is kept as its title and its link: never its text, which
 * can name people. A posting with no company is not one worth keeping.
 */
export function companyOfJob(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const companyObj = record(item.company);
  const companyStr = typeof item.company === "string" ? item.company : undefined;
  const site = first(
    companyObj?.domain,
    companyObj?.website,
    companyObj?.website_url,
    companyObj?.url,
    companyObj?.company_url,
    companyObj?.homepage,
    item.domain,
    item.website,
    item.company_website,
    item.company_domain,
  );
  const domain = site ? (normalizeDomain(site) ?? undefined) : undefined;
  const name = first(companyObj?.name) ?? first(companyStr) ?? first(item.company_name) ?? domain;
  const title = first(item.title, item.job_title);
  if (!name || !title) return null;
  const locationObj = record(item.location);
  const locationStr = typeof item.location === "string" ? item.location : undefined;
  const parsedLoc = locationStr ? parsePlace(locationStr) : undefined;
  const hq = record(companyObj?.hq) ?? {};
  const rawCity = first(locationObj?.city, parsedLoc?.city, item.city, item.hq_city, hq.city);
  const rawState = first(
    locationObj?.state,
    locationObj?.region,
    parsedLoc?.state,
    item.state,
    item.region,
    hq.state,
    hq.region,
  );
  const rawCountry = first(
    locationObj?.country_code,
    locationObj?.country,
    parsedLoc?.country,
    item.country_code,
    item.country,
    hq.country_code,
    hq.country,
  );
  const norm = normalizePlace(rawCity, rawState, rawCountry);
  const url = first(item.url, item.apply_url);
  const publishedAt = isoOf(item.date_posted ?? item.posted_at ?? item.published_at);
  const employees = companyObj
    ? count(companyObj.employees_on_linkedin, companyObj.size)
    : undefined;
  return {
    name,
    ...(domain ? { domain } : {}),
    ...withValue("industry", companyObj ? first(companyObj.industry) : undefined),
    ...withValue("city", norm.city),
    ...withValue("state", norm.state),
    ...withValue("country", norm.country),
    ...withNumber("employees", employees),
    evidence: {
      typeId: signalId,
      phrase: title.slice(0, 300),
      source: "vagas",
      ...(url && /^https?:\/\//i.test(url) ? { url } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    },
  };
}

/** One job card of the second jobs source as a company with its evidence. The company there is only a name. */
export function companyOfJobCard(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const name =
    (typeof item.company === "string" ? first(item.company) : undefined) ??
    first(record(item.company)?.name);
  const title = first(item.title);
  if (!name || !title) return null;
  const locRaw = first(item.location);
  const norm = parsePlace(locRaw);
  const site = first(item.domain, item.website, item.company_domain);
  const domain = site ? (normalizeDomain(site) ?? undefined) : undefined;
  const url = first(item.url);
  const validUrl = url && /^https?:\/\//i.test(url) ? url : undefined;
  const publishedAt = isoOf(item.posted_on);
  return {
    name,
    ...(domain ? { domain } : {}),
    ...withValue("city", norm.city),
    ...withValue("state", norm.state),
    ...withValue("country", norm.country),
    evidence: {
      typeId: signalId,
      phrase: title.slice(0, 300),
      source: "vagas",
      ...(validUrl ? { url: validUrl } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    },
  };
}

/** A head count from a number or a text such as "1.200" or "51-200 employees" (the lower bound). */
function count(...values: unknown[]): number | undefined {
  for (const value of values) {
    const n =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? Number.parseInt(value.replace(/[.,\s]/g, "").match(/\d+/)?.[0] ?? "", 10)
          : Number.NaN;
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return undefined;
}

/** The tax regime a source names, in whatever words it uses. */
export function taxRegimeOf(value: unknown): TaxRegime | undefined {
  const words = text(value)?.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (!words) return undefined;
  if (words.includes("simples") || words === "mei") return "simples";
  if (words.includes("presumido")) return "presumido";
  if (words.includes("real")) return "real";
  return undefined;
}

/** Folds a place or city/state string for comparison: lowercase, no accents, no punctuation. */
export function foldPlace(value: string | undefined | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Looks up a Brazilian state by 2-letter code or full name. */
export function resolveBrazilState(
  value: string | undefined | null,
): { code: string; name: string } | undefined {
  if (!value) return undefined;
  const f = foldPlace(value);
  if (!f) return undefined;
  return BRAZIL_STATES.find((s) => s.code.toLowerCase() === f || foldPlace(s.name) === f);
}

/**
 * Parses raw place strings into city, state and country.
 * Recognizes formats such as "São Paulo – SP", "Sao Paulo, SP", "São Paulo, São Paulo, Brazil", "SP".
 */
export function parsePlace(raw: string | undefined): {
  city?: string;
  state?: string;
  country?: string;
} {
  if (!raw) return {};
  const cleaned = raw.trim();
  if (!cleaned) return {};

  const region = metroPlaceOf(cleaned);
  if (region) return { city: region.city, state: region.state, country: "BR" };

  const directState = resolveBrazilState(cleaned);
  if (directState) {
    if (directState.code === "SP" || directState.code === "RJ") {
      return { city: directState.name, state: directState.code, country: "BR" };
    }
    return { state: directState.code, country: "BR" };
  }

  const parts = cleaned
    .split(/[,/–—]|(?:\s+-\s+)|(?:\s*-\s*(?=[A-Za-z]{2}\b))/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 1) {
    const part = parts[0]!;
    const stateMatch = resolveBrazilState(part);
    if (stateMatch) {
      if (stateMatch.code === "SP" || stateMatch.code === "RJ") {
        return { city: stateMatch.name, state: stateMatch.code, country: "BR" };
      }
      return { state: stateMatch.code, country: "BR" };
    }
    return { city: part };
  }

  let city: string | undefined;
  let state: string | undefined;
  let country: string | undefined;

  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!;
    const f = foldPlace(part);
    if (f === "brazil" || f === "brasil" || f === "br") {
      country = "BR";
      continue;
    }
    if (!state) {
      const stateMatch = resolveBrazilState(part);
      if (stateMatch) {
        state = stateMatch.code;
        country = "BR";
        continue;
      }
    }
    if (!city) {
      city = part;
    }
  }

  if (!city && parts[0]) {
    city = parts[0];
  }

  if (city && state) {
    const stateObj = BRAZIL_STATES.find((s) => s.code === state);
    if (stateObj && foldPlace(city) === foldPlace(stateObj.name)) {
      city = stateObj.name;
    }
  }

  return {
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(country ? { country } : {}),
  };
}

/** Standardizes city, state and country into consistent fields. */
export function normalizePlace(
  city?: string,
  state?: string,
  country?: string,
): { city?: string; state?: string; country?: string } {
  const parsedCity = parsePlace(city);
  const parsedState = resolveBrazilState(state);
  const finalState =
    parsedState?.code ??
    parsedCity.state ??
    (state && state.length === 2 ? state.toUpperCase() : undefined);
  let finalCity = parsedCity.city ?? (city && !parsedCity.state ? city.trim() : undefined);
  if (finalCity && finalState) {
    const stateObj = BRAZIL_STATES.find((s) => s.code === finalState);
    if (stateObj && foldPlace(finalCity) === foldPlace(stateObj.name)) {
      finalCity = stateObj.name;
    }
  }
  const fCountry = country ? foldPlace(country) : undefined;
  const finalCountry =
    fCountry === "brazil" || fCountry === "brasil" || fCountry === "br"
      ? "BR"
      : (country?.toUpperCase() ?? parsedCity.country);

  return {
    ...(finalCity ? { city: finalCity } : {}),
    ...(finalState ? { state: finalState } : {}),
    ...(finalCountry ? { country: finalCountry } : {}),
  };
}

/** The two-letter code of a state written by name ("São Paulo"), or the text itself when it is not one. */
export function stateCodeOf(value: string): string {
  if (value.length === 2) return value.toUpperCase();
  return BRAZIL_STATES.find((state) => fold(state.name) === fold(value))?.code ?? value;
}

/**
 * One row of the service's answer as a company. Each source names its fields its own way, so the common names are
 * tried in turn; a row with neither a name nor a site is not a company worth keeping.
 */
export function companyOf(row: unknown): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const location = record(item.location) ?? record(item.headquarters) ?? {};
  const site = first(item.domain, item.company_domain, item.website, item.website_url, item.url);
  const domain = site ? (normalizeDomain(site) ?? undefined) : undefined;
  // A source that gives only a site (some do) still found a company: the site stands in for its name.
  const name =
    first(
      item.name,
      item.company_name,
      item.companyName,
      item.organization,
      item.organization_name,
      item.org_name,
      item.company,
      item.legal_name,
      item.title,
    ) ?? domain;
  if (!name) return null;
  const industries = Array.isArray(item.industries) ? item.industries[0] : undefined;
  const rawCity = first(item.city, location.city, item.hq_city);
  const rawState = first(item.state, item.region, location.state, location.region);
  const rawCountry = first(
    item.country_code,
    item.country,
    location.country_code,
    location.country,
  );
  const norm = normalizePlace(rawCity, rawState, rawCountry);
  return {
    name,
    ...(domain ? { domain } : {}),
    ...withValue("industry", first(item.industry, industries, item.sector, item.category)),
    ...withValue("description", first(item.description, item.summary, item.tagline)),
    ...withValue("city", norm.city),
    ...withValue("state", norm.state),
    ...withValue("country", norm.country),
    ...withNumber(
      "employees",
      count(item.employees, item.employee_count, item.employeeCount, item.employees_count),
    ),
    ...(taxRegimeOf(item.tax_regime ?? item.regime_tributario ?? item.taxRegime)
      ? {
          taxRegime: taxRegimeOf(
            item.tax_regime ?? item.regime_tributario ?? item.taxRegime,
          ) as TaxRegime,
        }
      : {}),
  };
}

const same = (a: string | undefined, b: string | undefined) =>
  !a || !b || a.localeCompare(b, "pt", { sensitivity: "base" }) === 0;

/** Returns all known normalized places for a company (vacancy/search and CNPJ/registry). */
export function companyKnownPlaces(
  company: FoundCompany,
): Array<{ city?: string; state?: string; country?: string }> {
  const places: Array<{ city?: string; state?: string; country?: string }> = [];

  const vaga = normalizePlace(company.city, company.state, company.country);
  if (vaga.city || vaga.state || vaga.country) {
    places.push(vaga);
  }

  if (company.location) {
    const cnpjLoc = normalizePlace(
      company.location.city,
      company.location.state,
      company.location.country,
    );
    if (cnpjLoc.city || cnpjLoc.state || cnpjLoc.country) {
      places.push(cnpjLoc);
    }
  }

  return places;
}

/** Checks if a place matches the requested Discovery criteria. */
export function placeMatchesCriteria(
  place: { city?: string; state?: string; country?: string },
  criteria: DiscoveryCriteria,
): boolean {
  if (criteria.country && place.country && place.country.length === 2) {
    if (place.country.toUpperCase() !== criteria.country.toUpperCase()) {
      return false;
    }
  }

  const wantedState = criteria.state ? stateCodeOf(criteria.state) : undefined;
  const wantedCities = [criteria.city, ...(criteria.cities ?? [])].filter((c): c is string =>
    Boolean(c),
  );

  if (wantedState) {
    const matchesState =
      (place.state && stateCodeOf(place.state) === wantedState) ||
      (place.city && stateCodeOf(place.city) === wantedState);
    if (!matchesState) return false;
  }

  if (wantedCities.length > 0) {
    if (!place.city) return false;
    const fPlaceCity = foldPlace(place.city);
    // A city named with its state ("São Paulo - SP") is that one only.
    const matchesCity = wantedCities.some((wanted) => {
      const named = splitCityPlace(wanted);
      return (
        foldPlace(named.name) === fPlaceCity &&
        (!named.state || !place.state || stateCodeOf(place.state) === named.state)
      );
    });
    if (!matchesCity) return false;
  }

  return true;
}

/**
 * Keeps a company the search placed elsewhere out of the list when the round named a place.
 *
 * When state and/or city is requested:
 * - A company with an unknown place is dropped (it does not pass as "in the region").
 * - The vacancy place decides the state; a CNPJ headquarters only helps when the vacancy does not say one.
 */
export function inPlace(company: FoundCompany, criteria: DiscoveryCriteria): boolean {
  const wantedState = criteria.state ? stateCodeOf(criteria.state) : undefined;
  const wantedCities = [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string =>
    Boolean(city),
  );

  if (!wantedState && wantedCities.length === 0) {
    if (
      company.country &&
      company.country.length === 2 &&
      !same(company.country, criteria.country)
    ) {
      return false;
    }
    return true;
  }

  const places = companyKnownPlaces(company);
  if (places.length === 0) {
    return false;
  }

  const vacancy = places[0]!;
  if (
    criteria.country &&
    vacancy.country?.length === 2 &&
    vacancy.country.toUpperCase() !== criteria.country.toUpperCase()
  ) {
    return false;
  }
  if (wantedState) {
    const fromCity = vacancy.city ? stateCodeOf(vacancy.city) : undefined;
    const vacancyState = vacancy.state
      ? stateCodeOf(vacancy.state)
      : fromCity && fromCity.length === 2
        ? fromCity
        : undefined;
    if (vacancyState && vacancyState !== wantedState) return false;
  }

  return places.some((place) => placeMatchesCriteria(place, criteria));
}

/** Keeps a company whose size and tax regime fit what the round asked; one that does not say is kept. */
export function fitsProfile(company: FoundCompany, criteria: DiscoveryCriteria): boolean {
  const { employees, taxRegime } = company;
  if (employees !== undefined) {
    if (criteria.employeesMin !== undefined && employees < criteria.employeesMin) return false;
    if (criteria.employeesMax !== undefined && employees > criteria.employeesMax) return false;
  }
  const regimes = criteria.taxRegimes ?? [];
  if (regimes.length > 0 && taxRegime !== undefined && !regimes.includes(taxRegime)) return false;
  const profile = company.profile ?? {};
  // Missing rating, reviews, site or phone is not a miss: the runner keeps the company in review.
  if (
    criteria.minRating !== undefined &&
    profile.rating !== undefined &&
    profile.rating < criteria.minRating
  )
    return false;
  if (
    criteria.minReviews !== undefined &&
    profile.reviews !== undefined &&
    profile.reviews < criteria.minReviews
  )
    return false;
  return true;
}

/**
 * What to type in the map: the description the round gives, or else the description of each CNAE it names (a code
 * prefix reads as its first subclass).
 */
function mapQueries(criteria: DiscoveryCriteria): string[] {
  const described = criteria.query ?? criteria.industry ?? criteria.technology;
  if (described) return [described];
  const descriptions = (criteria.cnaes ?? []).flatMap((code) => {
    const description =
      cnaeByCode(code)?.description ??
      CNAE_SUBCLASSES.find((item) => item.code.startsWith(code))?.description;
    return description ? [description] : [];
  });
  return [...new Set(descriptions)].slice(0, MAX_MAP_QUERIES);
}

/** Where to look on the map: each neighborhood of each city, each city, the state, or Brazil, with the country. */
function mapPlaces(criteria: DiscoveryCriteria): string[] {
  const stateName = BRAZIL_STATES.find((state) => state.code === criteria.state)?.name;
  const cities = [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string =>
    Boolean(city),
  );
  const areas =
    cities.length > 0
      ? cities.map((city) => {
          const named = splitCityPlace(city);
          return [named.name, named.state ?? criteria.state].filter(Boolean).join(", ");
        })
      : criteria.state
        ? [criteria.state]
        : [];
  const districts = criteria.districts ?? [];
  const places =
    districts.length > 0
      ? districts.flatMap((district) =>
          (areas.length > 0 ? areas : [""]).map((area) =>
            [district, area].filter(Boolean).join(", "),
          ),
        )
      : cities.length > 0
        ? areas
        : [stateName ?? ""];
  return places.slice(0, MAX_MAP_PLACES).map((place) => (place ? `${place}, Brasil` : "Brasil"));
}

const folded = (value: string | undefined) =>
  (value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const among = (value: string | undefined, list: string[] | undefined) =>
  Boolean(value) &&
  (list ?? []).some((item) => folded(splitCityPlace(item).name) === folded(value));

/** True when the search asked for size and the registry did not confirm this company's size. */
export function isSizeUnconfirmed(company: FoundCompany, criteria: DiscoveryCriteria): boolean {
  const sizes = criteria.sizes ?? [];
  return sizes.length > 0 && (!company.cnpj || !company.profile?.size);
}

/**
 * Keeps a company that fits what the round asks of its registry and its place, after the cascade read them. Any
 * registry filter (size, CNAE, head office, opening date, Simples, MEI) keeps only companies whose CNPJ the registry
 * confirmed, so what is shown always matches what was asked. Neighborhoods named keep only companies in them; cities and
 * neighborhoods left out drop theirs.
 */
/**
 * Pre-Receita filter for the G26 cascade order:
 * (c) location -> (d) Google rating -> (e) general web contact (phone).
 * Runs before step (f) Receita enrichment so out-of-place, low-rating, or phone-less
 * leads never waste Federal Revenue lookups. Returns the LeftReason when dropped, or null to proceed.
 */
export function cascadePreRegistryReason(
  company: FoundCompany,
  criteria: DiscoveryCriteria,
): LeftReason | null {
  const profile = company.profile ?? {};
  const location = company.location ?? {};
  const city = location.city ?? company.city;
  const isVaga = company.evidence?.source === "vagas";
  // Step (c): location check when the source already gave a place (vagas may refine city via Receita)
  if (among(city, criteria.excludeCities) || among(company.city, criteria.excludeCities)) {
    return "place";
  }
  if (among(location.district, criteria.excludeDistricts)) {
    return "place";
  }
  const hasKnownPlace = Boolean(location.city || location.state || company.city || company.state);
  // Country alone is not a place: missing UF is not a contradiction (it stays for review).
  if (!isVaga && hasKnownPlace && !inPlace(company, criteria)) {
    return "place";
  }
  // Step (d): only drop a proven low rating or review count. Missing data continues to Receita / review.
  if (
    criteria.minRating !== undefined &&
    profile.rating !== undefined &&
    profile.rating < criteria.minRating
  ) {
    return "rating";
  }
  if (
    criteria.minReviews !== undefined &&
    profile.reviews !== undefined &&
    profile.reviews < criteria.minReviews
  ) {
    return "reviews";
  }
  return null;
}

/**
 * Returns the exact LeftReason why a company failed post-Receita validation, or null when it fits all criteria.
 */
export function registryRejectionReason(
  company: FoundCompany,
  criteria: DiscoveryCriteria,
): LeftReason | null {
  if (criteria.cnpjs?.length) {
    const clean = company.cnpj?.replace(/\D/g, "") ?? "";
    if (!clean) return "not_in_registry";
    const allowed = criteria.cnpjs.some((wanted) =>
      wanted.length === 8 ? clean.startsWith(wanted) : clean === wanted,
    );
    if (!allowed) return "not_in_registry";
  }
  const profile = company.profile ?? {};
  const sizes = criteria.sizes ?? [];
  const effectiveCnaes = criteria.cnaes?.length ? criteria.cnaes : segmentCnaes(criteria.segment);
  // Missing registry, rating or site data is not a miss: only a proven contradiction drops the company.
  if (
    sizes.length > 0 &&
    profile.size &&
    !sizes.some((size) => size.toLowerCase() === profile.size?.toLowerCase())
  ) {
    return "size";
  }
  if (
    criteria.capitalMin !== undefined &&
    profile.capital !== undefined &&
    profile.capital < criteria.capitalMin
  ) {
    return "size";
  }
  if (
    criteria.capitalMax !== undefined &&
    profile.capital !== undefined &&
    profile.capital > criteria.capitalMax
  ) {
    return "size";
  }
  if (effectiveCnaes.length > 0) {
    const codes = [
      profile.cnae?.code,
      ...(criteria.cnaeScope === "primary"
        ? []
        : (profile.secondaryCnaes ?? []).map((item) => item.code)),
    ]
      .filter((code): code is string => Boolean(code))
      .map((code) => code.replace(/\D/g, ""));
    const wantedCnaes = effectiveCnaes.map((c) => c.replace(/\D/g, "")).filter(Boolean);
    if (
      codes.length > 0 &&
      !wantedCnaes.some((wanted) => codes.some((code) => code.startsWith(wanted)))
    ) {
      return "activity";
    }
  }
  if (criteria.branch && profile.branch && profile.branch !== criteria.branch) return "branch";
  if (criteria.openedFrom && profile.openedAt && profile.openedAt < criteria.openedFrom) {
    return "opened";
  }
  if (criteria.openedTo && profile.openedAt && profile.openedAt > criteria.openedTo) {
    return "opened";
  }
  if (
    criteria.simples !== undefined &&
    profile.simples !== undefined &&
    profile.simples !== criteria.simples
  ) {
    return "simples";
  }
  if (criteria.mei !== undefined && profile.mei !== undefined && profile.mei !== criteria.mei) {
    return "mei";
  }
  if (
    criteria.minRating !== undefined &&
    profile.rating !== undefined &&
    profile.rating < criteria.minRating
  ) {
    return "rating";
  }
  if (
    criteria.minReviews !== undefined &&
    profile.reviews !== undefined &&
    profile.reviews < criteria.minReviews
  ) {
    return "reviews";
  }
  const location = company.location ?? {};
  const city = location.city ?? company.city;
  const hasKnownPlace = Boolean(location.city || location.state || company.city || company.state);
  if (hasKnownPlace && !inPlace(company, criteria)) return "place";
  if (
    criteria.districts?.length &&
    location.district &&
    !among(location.district, criteria.districts)
  ) {
    return "place";
  }
  if (among(city, criteria.excludeCities) || among(company.city, criteria.excludeCities)) {
    return "place";
  }
  if (among(location.district, criteria.excludeDistricts)) return "place";
  return null;
}

export function fitsRegistry(company: FoundCompany, criteria: DiscoveryCriteria): boolean {
  return registryRejectionReason(company, criteria) === null;
}

/**
 * A Brazilian address as a map writes it, "Rua X, 123 - Bairro, Cidade - UF, 01234-567, Brasil", in its parts. What it
 * cannot read is left out.
 */
export function brazilAddress(address: string): Partial<AccountLocation> {
  const parts = address.split(",").map((part) => part.trim());
  const cep = address.match(/\b(\d{5})-?(\d{3})\b/);
  const placeIndex = parts.findIndex((part) => /\s-\s[A-Z]{2}$/.test(part));
  const place = placeIndex >= 0 ? parts[placeIndex]?.match(/^(.*)\s-\s([A-Z]{2})$/) : null;
  const before = placeIndex > 0 ? parts.slice(0, placeIndex) : [];
  const [streetPart, ...rest] = before;
  const numberAndDistrict = rest.join(", ").split(" - ");
  return {
    ...(streetPart ? { street: streetPart } : {}),
    ...(numberAndDistrict[0] ? { number: numberAndDistrict[0].trim() } : {}),
    ...(numberAndDistrict[1] ? { district: numberAndDistrict[1].trim() } : {}),
    ...(place?.[1] ? { city: place[1].trim() } : {}),
    ...(place?.[2] ? { state: place[2] } : {}),
    ...(cep ? { postalCode: `${cep[1]}${cep[2]}` } : {}),
  };
}

/** One place of a map search as a company: name, site, the exact point and address, and what the listing says. */
export function companyOfPlace(row: unknown): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const site = first(item.website, item.site);
  const domain = site ? (normalizeDomain(site) ?? undefined) : undefined;
  const name = first(item.name, item.title) ?? domain;
  if (!name) return null;
  const latitude = typeof item.latitude === "number" ? item.latitude : undefined;
  const longitude = typeof item.longitude === "number" ? item.longitude : undefined;
  // The map writes some addresses with the place's own name in front: "Alfa, R. X, 12 - Centro, …".
  const written = first(item.address);
  const address = written?.toLowerCase().startsWith(`${name.toLowerCase()}, `)
    ? written.slice(name.length + 2)
    : written;
  const place = address ? brazilAddress(address) : {};
  const phone = first(item.phone);
  const url = first(item.url);
  const rating = typeof item.rating === "number" ? item.rating : undefined;
  const reviews = count(item.reviewCount, item.review_count, item.reviews);
  const category = first(item.category);
  return {
    name,
    ...(domain ? { domain } : {}),
    ...withValue("industry", category),
    ...withValue("city", place.city),
    ...withValue("state", place.state),
    country: "BR",
    location: {
      ...place,
      ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
    },
    profile: {
      ...(phone && !phone.includes("[") ? { phone } : {}),
      ...(rating !== undefined ? { rating } : {}),
      ...(reviews !== undefined ? { reviews } : {}),
      ...(category ? { category } : {}),
      ...(url && /^https:\/\//.test(url) ? { mapsUrl: url } : {}),
    },
  };
}

/**
 * The operator's data service, which routes a company search to the cheapest source that can answer it. The raw
 * answer and the name of the source are dropped here, so nothing about the vendor goes further.
 */
export class RoutedDiscovery implements DiscoveryProvider {
  readonly name = "data";
  private readonly fetcher: typeof fetch;
  private readonly credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;

  /** `credentials` is asked on every search, so a key saved or changed in the app is used at once. */
  constructor(options: {
    credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;
    fetcher?: typeof fetch;
  }) {
    this.credentials = options.credentials;
    this.fetcher = options.fetcher ?? fetch;
  }

  /**
   * Places on the map for what the round looks for, in each city it names (or its state, or Brazil). This is the first
   * step of the cascade: the map gives the exact address, the site, the phone and the rating.
   */
  private async searchMaps(
    criteria: DiscoveryCriteria,
    limit: number,
    credentials: { baseUrl: string; token: string },
    onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
  ): Promise<FoundCompany[]> {
    const queries = mapQueries(criteria);
    const located = mapPlaces(criteria);
    // Each description in each place, up to a ceiling on what one run spends.
    const searches = queries
      .flatMap((query) => located.map((location) => ({ query, location })))
      .slice(0, MAX_MAP_SEARCHES);
    const rows: unknown[] = [];
    for (const { query, location } of searches) {
      const response = await this.fetcher(
        `${credentials.baseUrl.replace(/\/+$/, "")}/call/anyapi.google.serp.maps`,
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "X-Treg-Token": credentials.token,
            "X-Treg-Route-Max-Cost": MAX_COST_PER_MAP_SEARCH_USD,
          },
          // More places than companies wanted: the filters and the registry take some out. In Portuguese, so the
          // categories read as people here write them.
          body: JSON.stringify({
            query,
            location,
            limit: Math.min(MAX_MAP_ROWS, limit * 3),
            language: "pt",
          }),
        },
      );
      if (!response.ok) {
        throw Object.assign(new Error(`The data service answered ${response.status}.`), {
          status: response.status,
        });
      }
      const answer = (await response.json()) as Row & {
        output?: Row | null;
        _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null;
      };
      const cost = costMicrosOf(response, answer);
      if (cost !== undefined) onCost?.(cost);
      const data = record(answer.output?.data);
      const found = Array.isArray(answer.rows)
        ? answer.rows
        : (rowsOf(data ?? undefined) ??
          rowsOf(answer.output) ??
          (Array.isArray(answer.output?.rows) ? answer.output.rows : []));
      rows.push(...(found as unknown[]));
    }
    const named = rows
      .map(companyOfPlace)
      .filter((company): company is FoundCompany => company !== null);
    const seen = new Set<string>();
    const placed = named.filter((company) => {
      const key =
        company.domain ?? `${company.name.toLowerCase()}|${company.location?.street ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return inPlace(company, criteria) && fitsProfile(company, criteria);
    });
    onStats?.({ returned: rows.length, named: named.length, inPlace: placed.length });
    return placed.slice(0, limit * 2);
  }

  /** Job postings across companies for the roles of the round: each company hiring is a company found. */
  private async searchJobs(
    criteria: DiscoveryCriteria,
    signalId: string,
    limit: number,
    credentials: { baseUrl: string; token: string },
    onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
  ): Promise<FoundCompany[]> {
    const askedRoles = criteria.jobRoles ?? [];
    if (askedRoles.length === 0) {
      onStats?.({ returned: 0, named: 0, inPlace: 0 });
      return [];
    }
    const queryRoles = expandJobRoles(askedRoles);
    const searchCities = [criteria.city, ...(criteria.cities ?? [])]
      .filter((c): c is string => Boolean(c))
      .map((c) => splitCityPlace(c).name)
      .filter(Boolean);
    const hasRegionFilter = Boolean(criteria.state || searchCities.length > 0);
    const maxResults = hasRegionFilter
      ? Math.min(MAX_JOB_ROWS, Math.max(limit * 8, 25))
      : Math.min(MAX_JOB_ROWS, Math.max(limit * 3, limit));

    const firstBody = {
      job: {
        title: { include: queryRoles },
        ...(criteria.country === "BR"
          ? {
              location: {
                country_code: { include: ["BR"] },
                ...(searchCities.length > 0 ? { city: { include: searchCities } } : {}),
              },
            }
          : {}),
      },
      max_results: maxResults,
    };
    const response = await this.fetcher(
      `${credentials.baseUrl.replace(/\/+$/, "")}/call/blitzapi.jobs.search`,
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "X-Treg-Token": credentials.token,
          "X-Treg-Route-Max-Cost": MAX_COST_PER_DISCOVERY_USD,
        },
        body: JSON.stringify(firstBody),
      },
    );

    let firstError: (Error & { status?: number }) | undefined;
    let firstRows: unknown[] = [];
    if (!response.ok) {
      if (response.status === 402 || response.status >= 500) {
        firstError = Object.assign(new Error(`The data service answered ${response.status}.`), {
          status: response.status,
        });
      } else {
        throw Object.assign(new Error(`The data service answered ${response.status}.`), {
          status: response.status,
        });
      }
    } else {
      const answer = (await response.json()) as {
        output?: Row | null;
        raw?: Row | null;
        _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null;
      };
      const cost = costMicrosOf(response, answer);
      if (cost !== undefined) onCost?.(cost);
      firstRows = jobRowsOf(answer);
    }

    const firstNamed = firstRows
      .map((row) => companyOfJob(row, signalId))
      .filter(
        (company): company is FoundCompany =>
          company !== null && jobTitleMatchesRoles(company.evidence?.phrase, askedRoles),
      );

    const keyOf = (company: FoundCompany) => company.domain ?? company.name.toLowerCase();
    const recipe = SIGNAL_DISCOVERY_RECIPES[signalId];
    const minPostings = recipe?.source === "jobs" ? (recipe.minPostings ?? 1) : 1;

    const filterPlaced = (companies: FoundCompany[]) => {
      const postings = new Map<string, number>();
      for (const company of companies)
        postings.set(keyOf(company), (postings.get(keyOf(company)) ?? 0) + 1);
      const seen = new Set<string>();
      return companies
        .filter((company) => {
          const key = keyOf(company);
          if (seen.has(key) || (postings.get(key) ?? 0) < minPostings) return false;
          seen.add(key);
          return inPlace(company, criteria);
        })
        .map((company) => ({ ...company, postings: postings.get(keyOf(company)) }));
    };

    const firstPlaced = filterPlaced(firstNamed);

    const secondRows: unknown[] = [];
    const secondNamed: FoundCompany[] = [];

    if (firstPlaced.length === 0) {
      const cardRoles = queryRoles.slice(0, MAX_JOB_CARD_ROLES);
      const stateName = criteria.state
        ? (BRAZIL_STATES.find((s) => s.code === criteria.state)?.name ?? criteria.state)
        : undefined;
      const lugar =
        criteria.country === "BR"
          ? searchCities.length > 0
            ? criteria.state
              ? `${searchCities[0]}, ${criteria.state}`
              : searchCities[0]
            : (stateName ?? "Brazil")
          : undefined;

      for (const role of cardRoles) {
        const secondBody = {
          query: role,
          ...(lugar ? { location: lugar } : {}),
          posted: "month",
          limit: MAX_JOB_ROWS,
        };
        const secondResponse = await this.fetcher(
          `${credentials.baseUrl.replace(/\/+$/, "")}/call/${JOB_CARDS_ENDPOINT}`,
          {
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
              "X-Treg-Token": credentials.token,
              "X-Treg-Route-Max-Cost": MAX_COST_PER_DISCOVERY_USD,
            },
            body: JSON.stringify(secondBody),
          },
        );
        if (!secondResponse.ok) {
          if (firstError && secondRows.length === 0) throw firstError;
          break;
        }
        const answer = (await secondResponse.json()) as {
          output?: Row | null;
          raw?: Row | null;
          _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null;
        };
        const cost = costMicrosOf(secondResponse, answer);
        if (cost !== undefined) onCost?.(cost);
        const rows = jobRowsOf(answer);
        secondRows.push(...rows);
        const named = rows
          .map((row) => companyOfJobCard(row, signalId))
          .filter(
            (company): company is FoundCompany =>
              company !== null && jobTitleMatchesRoles(company.evidence?.phrase, askedRoles),
          );
        secondNamed.push(...named);
      }
    }

    if (firstPlaced.length > 0) {
      onStats?.({
        returned: firstRows.length,
        named: firstNamed.length,
        inPlace: firstPlaced.length,
      });
      return firstPlaced.slice(0, limit * 2);
    }

    const allNamed = [...firstNamed, ...secondNamed];
    const allPlaced = filterPlaced(allNamed);
    onStats?.({
      returned: firstRows.length + secondRows.length,
      named: allNamed.length,
      inPlace: allPlaced.length,
    });
    return allPlaced.slice(0, limit * 2);
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    onCost?: CostReport,
    onStats?: (stats: SearchStats) => void,
  ): Promise<FoundCompany[]> {
    const credentials = await this.credentials();
    if (!credentials) throw new Error("Enrichment is not set up");
    const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
    if (criteria.signal && recipe?.source === "jobs") {
      return this.searchJobs(criteria, criteria.signal, limit, credentials, onCost, onStats);
    }
    // In Brazil the map is the first step: it finds local companies with their exact address.
    if (
      criteria.country === "BR" &&
      (criteria.query || criteria.industry || criteria.technology || criteria.cnaes?.length)
    ) {
      return this.searchMaps(criteria, limit, credentials, onCost, onStats);
    }
    // The service has no state or city filter, so the place goes into the description it searches for.
    const query = [criteria.query, criteria.city, ...(criteria.cities ?? []), criteria.state]
      .filter(Boolean)
      .join(" ");
    const body = {
      ...(query ? { q: query } : {}),
      ...(criteria.industry ? { industry: criteria.industry } : {}),
      ...(criteria.technology ? { technology: criteria.technology } : {}),
      country: criteria.country,
      limit,
    };
    const response = await this.fetcher(
      `${credentials.baseUrl.replace(/\/+$/, "")}/call/treg.companies.search`,
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "X-Treg-Token": credentials.token,
          "X-Treg-Route-Max-Cost": MAX_COST_PER_DISCOVERY_USD,
        },
        body: JSON.stringify(body),
      },
    );
    // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
    if (!response.ok) {
      throw Object.assign(new Error(`The data service answered ${response.status}.`), {
        status: response.status,
      });
    }
    const answer = (await response.json()) as {
      output?: Row | null;
      raw?: Row | null;
      _treg?: { charged_micro?: unknown; cost_micro?: unknown } | null;
    };
    const cost = costMicrosOf(response, answer);
    if (cost !== undefined) onCost?.(cost);
    const rows = rowsOf(answer.output) ?? rowsOf(answer.raw) ?? [];
    const named = rows
      .map(companyOf)
      .filter((company): company is FoundCompany => company !== null);
    const placed = named.filter(
      (company) => inPlace(company, criteria) && fitsProfile(company, criteria),
    );
    onStats?.({ returned: rows.length, named: named.length, inPlace: placed.length });
    return placed.slice(0, limit);
  }
}
