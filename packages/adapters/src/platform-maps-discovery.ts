import type { DiscoveryCriteria } from "@althius/contracts";
import {
  BRAZIL_STATES,
  brlToCostMicros,
  DISCOVERY_CREDITS_PER_COMPANY_PAID,
  metroRegionOf,
  normalizeDomain,
  PLATFORM_CREDIT_VALUE_BRL,
  splitCityPlace,
} from "@althius/contracts";
import { CNAE_SUBCLASSES, cnaeByCode } from "@althius/contracts/cnae-catalog";
import { activityByCode } from "@althius/contracts/cnae-synonyms";
import type { CnpjBaseResult, PrismaClient } from "@althius/db";
import {
  cnpjCandidatesForPlaces,
  cnpjEstablishmentsByCnpjs,
  cnpjNameIndexReady,
  knownCnpjRoots,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { runApifyActor } from "./apify-client.js";
import { companyOfBase, foldKey } from "./cnpj-base.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { fitsProfile, fitsRegistry, inPlace, stateCodeOf } from "./discovery-provider.js";
import { underCeiling } from "./provider-hold.js";

/** The map actor: businesses of a search in a place, with site, phone, address and rating. */
export const MAPS_ACTOR = "compass~crawler-google-places";
/** The most places one run of one city lists. */
const MAX_PLACES_PER_RUN = 60;
/** The most cities one search runs the map in. */
const MAX_MAP_CITIES = 6;
/** What one run of the map may cost at most, in US dollars: the least the service accepts. It bills only the places listed. */
const MAX_CHARGE_PER_MAP_RUN_USD = 0.5;
const MAP_TIMEOUT_SECONDS = 120;
/** The most map runs one search makes: the city, its neighbors, the city again in other words. */
const MAX_MAP_STEPS = 3;
/** How long one search may keep looking before it gives what it has. */
const SEARCH_DEADLINE_MS = 90_000;
/** A step is not started with less time than this left: a map run takes about that long. */
const MIN_STEP_MS = 25_000;
/** Places listed for each company asked: about one in five listed businesses passes the registry's filters. */
const PLACES_PER_COMPANY = 2;
/** When the search also asks size, MEI or Simples, only about one listed business in four passes. */
const PLACES_PER_COMPANY_FILTERED = 4;
/**
 * What the map service really billed on 12/11/2026, in millionths of a US dollar: 4000 for each place listed and
 * 200 to start a run. Estimated here because the service answers a run without its cost.
 */
const MAPS_PLACE_COST_MICROS = 4_000;
const MAPS_RUN_COST_MICROS = 200;
/** What a company found through the map brings in, in the same millionths of a dollar as the map's price. */
const MAPS_COMPANY_VALUE_MICROS = brlToCostMicros(
  DISCOVERY_CREDITS_PER_COMPANY_PAID * PLATFORM_CREDIT_VALUE_BRL,
);
/**
 * A search looks again (neighbor cities, other words) only while the map has paid for itself so far: the companies it
 * delivered for each place listed, priced at what a company is charged, must cover the place's price with this margin.
 * A rare filter (a size, MEI, Simples) that the map's businesses seldom meet otherwise spends on places nobody pays for.
 */
const MAPS_WIDEN_MARGIN = 1.25;
/** The most neighbor cities one widening run looks in. */
const MAX_NEIGHBORS = 6;

/** The capital of each state: where a search over a whole state, or Brazil, looks on the map. */
const CAPITALS: Record<string, string> = {
  AC: "Rio Branco",
  AL: "Maceió",
  AP: "Macapá",
  AM: "Manaus",
  BA: "Salvador",
  CE: "Fortaleza",
  DF: "Brasília",
  ES: "Vitória",
  GO: "Goiânia",
  MA: "São Luís",
  MT: "Cuiabá",
  MS: "Campo Grande",
  MG: "Belo Horizonte",
  PA: "Belém",
  PB: "João Pessoa",
  PR: "Curitiba",
  PE: "Recife",
  PI: "Teresina",
  RJ: "Rio de Janeiro",
  RN: "Natal",
  RS: "Porto Alegre",
  RO: "Porto Velho",
  RR: "Boa Vista",
  SC: "Florianópolis",
  SP: "São Paulo",
  SE: "Aracaju",
  TO: "Palmas",
};
/** Across Brazil with no city named, the map looks in the largest markets first. */
const LARGEST_MARKETS = ["SP", "RJ", "MG", "PR", "RS", "BA"];

/** Whether a search asks something only a map answers: a site, or a rating and reviews. */
export function needsMap(criteria: DiscoveryCriteria): boolean {
  return Boolean(
    criteria.hasWebsite || criteria.minRating !== undefined || criteria.minReviews !== undefined,
  );
}

/**
 * Whether a search only describes the companies in words (no activity code, no segment, no signal, no source chosen):
 * the map lists the businesses the words name, so it is answered there, on the platform's own key.
 */
export function describedOnly(criteria: DiscoveryCriteria): boolean {
  return Boolean(
    (criteria.query || criteria.industry || criteria.technology) &&
      !criteria.cnaes?.length &&
      !criteria.segment &&
      !criteria.signal &&
      criteria.via === undefined &&
      (criteria.country ?? "BR") === "BR",
  );
}

/** Whether a search asks something only the Federal Revenue's data answers. */
export function asksRegistry(criteria: DiscoveryCriteria): boolean {
  return Boolean(
    criteria.cnaes?.length ||
      criteria.sizes?.length ||
      criteria.capitalMin !== undefined ||
      criteria.capitalMax !== undefined ||
      criteria.branch ||
      criteria.openedFrom ||
      criteria.openedTo ||
      criteria.simples !== undefined ||
      criteria.mei !== undefined,
  );
}

/** The cities to look in on the map, each with its state: the ones named, or capitals, never one left out. */
export function mapCities(criteria: DiscoveryCriteria): { name: string; state: string }[] {
  const named = [criteria.city, ...(criteria.cities ?? [])]
    .filter((city): city is string => Boolean(city))
    .map(splitCityPlace)
    .flatMap((city) => {
      const state = city.state ?? criteria.state;
      return state ? [{ name: city.name, state }] : [];
    });
  const left = new Set(
    (criteria.excludeCities ?? []).map((city) => foldKey(splitCityPlace(city).name)),
  );
  const fallback = criteria.state
    ? [{ name: CAPITALS[criteria.state] ?? "", state: criteria.state }]
    : LARGEST_MARKETS.map((state) => ({ name: CAPITALS[state] ?? "", state }));
  return (named.length > 0 ? named : fallback)
    .filter((city) => city.name && !left.has(foldKey(city.name)))
    .slice(0, MAX_MAP_CITIES);
}

/** What to type in the map: the words the search gives, or the short description of each activity asked. */
export function mapQuery(criteria: DiscoveryCriteria): string {
  const words = criteria.query ?? criteria.industry ?? criteria.technology;
  if (words) return words;
  const code = criteria.cnaes?.[0];
  const description = code
    ? (cnaeByCode(code)?.description ??
      CNAE_SUBCLASSES.find((item) => item.code.startsWith(code))?.description)
    : undefined;
  // "Serviços advocatícios" reads as people type it; the CNAE's long tail ("exceto…") is not typed.
  return (description ?? "empresa").split(/[;,(]| exceto /i)[0]?.trim() || "empresa";
}

const digits = (value: unknown) => (typeof value === "string" ? value.replace(/\D/g, "") : "");

/** A Brazilian phone as the registry keeps it: DDD and number, without the country code. */
export function registryPhone(value: unknown): string | undefined {
  let number = digits(value);
  if (number.startsWith("55") && number.length >= 12) number = number.slice(2);
  if (number.startsWith("0")) number = number.slice(1);
  return /^\d{10,11}$/.test(number) ? number : undefined;
}

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** One business of the map actor as a company: name, site, phone, rating, address and where it is. */
export function companyOfMapRow(row: unknown): FoundCompany | null {
  if (!row || typeof row !== "object") return null;
  const item = row as Record<string, unknown>;
  if (item.permanentlyClosed === true) return null;
  const name = text(item.title) ?? text(item.name);
  if (!name) return null;
  const site = text(item.website);
  const domain = site ? (normalizeDomain(site) ?? undefined) : undefined;
  const state = text(item.state) ? stateCodeOf(String(item.state)) : undefined;
  const city = text(item.city);
  const phone = text(item.phoneUnformatted) ?? text(item.phone);
  const rating = typeof item.totalScore === "number" ? item.totalScore : undefined;
  const reviews = typeof item.reviewsCount === "number" ? item.reviewsCount : undefined;
  const category = text(item.categoryName);
  const point = item.location as { lat?: unknown; lng?: unknown } | undefined;
  const url = text(item.url);
  return {
    name,
    ...(domain ? { domain } : {}),
    ...(category ? { industry: category } : {}),
    ...(city ? { city } : {}),
    ...(state && state.length === 2 ? { state } : {}),
    country: "BR",
    location: {
      ...(text(item.street) ? { street: text(item.street) } : {}),
      ...(text(item.neighborhood) ? { district: text(item.neighborhood) } : {}),
      ...(city ? { city } : {}),
      ...(state && state.length === 2 ? { state } : {}),
      ...(digits(item.postalCode).length === 8 ? { postalCode: digits(item.postalCode) } : {}),
      ...(typeof point?.lat === "number" && typeof point?.lng === "number"
        ? { latitude: point.lat, longitude: point.lng }
        : {}),
    },
    profile: {
      ...(phone ? { phone } : {}),
      ...(rating !== undefined ? { rating } : {}),
      ...(reviews !== undefined ? { reviews } : {}),
      ...(category ? { category } : {}),
      ...(url && /^https:\/\//.test(url) ? { mapsUrl: url } : {}),
    },
  };
}

type City = { name: string; state: string };

/**
 * Lists the businesses of one search in one or more cities, through the platform's own map service, in one run:
 * `limit` places in each city. Each business says its own city.
 */
export type MapSource = (request: {
  query: string;
  places: City[];
  limit: number;
  timeoutSeconds?: number;
}) => Promise<FoundCompany[]>;

/** The map through the platform's key: the Althius intelligence, paid by credits, never the workspace's own apps. */
export function platformMapSource(deps: {
  token: () => Promise<string | undefined>;
  fetcher?: typeof fetch;
}): MapSource {
  return async ({ query, places, limit, timeoutSeconds }) => {
    const token = await deps.token();
    if (!token) throw new Error("Discovery map is not set up");
    const stateName = (state: string) =>
      BRAZIL_STATES.find((item) => item.code === state)?.name ?? state;
    const [only] = places;
    // One city is searched at its place; several in one run, each named in its own search.
    const where =
      places.length === 1 && only
        ? {
            searchStringsArray: [query],
            locationQuery: `${only.name}, ${stateName(only.state)}, Brasil`,
          }
        : { searchStringsArray: places.map((city) => `${query} em ${city.name} - ${city.state}`) };
    const rows = await runApifyActor({
      token,
      actorId: MAPS_ACTOR,
      input: {
        ...where,
        maxCrawledPlacesPerSearch: Math.min(MAX_PLACES_PER_RUN, Math.max(5, limit)),
        language: "pt-BR",
        countryCode: "br",
        // Not `skipClosedPlaces`: the service bills a filter fee for every place, and a closed one is dropped when read.
        scrapePlaceDetailPage: false,
        scrapeContacts: false,
        maxReviews: 0,
        maxImages: 0,
      },
      timeoutSeconds: Math.min(MAP_TIMEOUT_SECONDS, timeoutSeconds ?? MAP_TIMEOUT_SECONDS),
      maxChargeUsd: MAX_CHARGE_PER_MAP_RUN_USD,
      ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
    });
    return rows.map(companyOfMapRow).filter((company): company is FoundCompany => company !== null);
  };
}

/**
 * Other words people type for the activity asked, for a second look in the same city: the activity's own name and its
 * longer synonyms ("escritório de advocacia"), never the words already searched.
 */
export function otherMapQuery(criteria: DiscoveryCriteria, used: string): string | undefined {
  const code = criteria.cnaes?.[0];
  const activity = code && code.length === 7 ? activityByCode(code) : undefined;
  if (!activity) return undefined;
  const usedKey = foldKey(used);
  return [activity.title, ...activity.synonyms.filter((word) => word.includes(" "))].find(
    (word) => foldKey(word) !== usedKey && foldKey(word).length > 3,
  );
}

/** Words of a business name that tell it apart: no legal suffixes, articles or the activity's own common words. */
const COMMON_WORDS = new Set(
  [
    "ltda",
    "me",
    "epp",
    "eireli",
    "sa",
    "s/a",
    "cia",
    "e",
    "de",
    "da",
    "do",
    "das",
    "dos",
    "the",
    "and",
    "advogados",
    "advocacia",
    "associados",
    "sociedade",
    "escritorio",
    "servicos",
    "comercio",
    "empresa",
    "consultoria",
    "juridica",
    "juridico",
    "law",
    "legal",
    "advogado",
    "advogada",
    "individual",
    "dra",
    "doutor",
    "doutora",
  ].map((word) => foldKey(word)),
);

export function nameWords(name: string): string[] {
  return foldKey(name)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((word) => word.length >= 3 && !COMMON_WORDS.has(word));
}

/**
 * The ways a registry may keep a phone: as written, and a mobile with or without the ninth digit that came in 2012-2016,
 * since many companies never updated it.
 */
export function phoneVariants(phone: string | undefined): string[] {
  if (!phone) return [];
  const ddd = phone.slice(0, 2);
  const number = phone.slice(2);
  if (number.length === 9 && number.startsWith("9")) return [phone, ddd + number.slice(1)];
  if (number.length === 8 && /^[6-9]/.test(number)) return [phone, `${ddd}9${number}`];
  return [phone];
}

/** How a map business was told in the registry: the first two are the original rules, the rest came after. */
export type MatchMethod =
  | "cnpj"
  | "phone"
  | "name"
  | "phone_variant"
  | "postal_code"
  | "domain"
  | "address";

/** The number of a map address ("Av. Paulista, 1000 - Bela Vista" gives "1000"). */
function streetNumber(street: string | undefined): string | undefined {
  return street?.match(/,\s*(\d{1,6})\b/)?.[1];
}

/** The site's own name without its endings: "silvasouza.adv.br" gives "silvasouza". */
function domainLabel(domain: string | undefined): string | undefined {
  const label = domain
    ?.replace(/^www\./, "")
    .split(".")[0]
    ?.replace(/[^a-z0-9]/g, "");
  return label && label.length >= 4 ? label : undefined;
}

/**
 * How sure a registry row is the map's business, and by what. The original rules: the same phone, or the distinctive
 * words of the name agreeing. Added: the phone with or without the mobile's ninth digit; the same CEP and one
 * distinctive word; the site's name holding a distinctive word of the registry's name; the same CEP and street number.
 */
const CORPORATE_SUFFIXES = new Set(["ltda", "sa", "me", "epp", "eireli", "ss", "slu", "mei", "ei"]);
const GENERIC_SINGLE_BRAND_WORDS = new Set([
  "grupo",
  "brasil",
  "nacional",
  "central",
  "comercio",
  "servicos",
  "solucoes",
  "consultoria",
  "tecnologia",
  "sistema",
  "sistemas",
  "engenharia",
  "contabilidade",
  "advocacia",
  "industria",
  "distribuidora",
  "transportes",
  "comercial",
  "global",
  "digital",
  "clinica",
  "loja",
  "casa",
  "auto",
  "mega",
  "nova",
  "real",
]);

const coreWords = (value: string | null | undefined) =>
  nameWords(value ?? "").filter((word) => !CORPORATE_SUFFIXES.has(word));

/**
 * How sure a registry row is the map's business, and by what. Single-word names match on their own when the
 * registry's trade/legal core is that exact single word, or leads a 2-word core (`"BRAND CONTABILIDADE LTDA"`) with a
 * non-generic brand word, preventing generic 1-word false matches.
 */
export function matchOf(
  place: FoundCompany,
  row: CnpjBaseResult,
): { score: number; method?: MatchMethod } {
  const placeCnpj = place.cnpj?.replace(/\D/g, "");
  if (placeCnpj && row.cnpj === placeCnpj) {
    return { score: 10, method: "cnpj" };
  }
  const phone = registryPhone(place.profile?.phone);
  const samePhone = Boolean(phone && row.phone && row.phone === phone);
  const placeWords = new Set(nameWords(place.name));
  const rowWords = new Set([...nameWords(row.tradeName ?? ""), ...nameWords(row.legalName ?? "")]);
  const shared = [...placeWords].filter((word) => rowWords.has(word)).length;
  let strongNameMatch = placeWords.size >= 2 && shared >= 2;
  if (!strongNameMatch && placeWords.size === 1 && shared === 1) {
    const onlyWord = [...placeWords][0]!;
    const tradeCore = coreWords(row.tradeName);
    const legalCore = coreWords(row.legalName);
    const distinctiveLead = onlyWord.length >= 4 && !GENERIC_SINGLE_BRAND_WORDS.has(onlyWord);
    strongNameMatch =
      (tradeCore.length === 1 && tradeCore[0] === onlyWord) ||
      (legalCore.length === 1 && legalCore[0] === onlyWord) ||
      (distinctiveLead &&
        ((tradeCore.length === 2 && tradeCore[0] === onlyWord) ||
          (legalCore.length === 2 && legalCore[0] === onlyWord)));
  }
  const nameScore = strongNameMatch ? 1 + shared / placeWords.size : 0;
  const original = (samePhone ? 3 : 0) + nameScore;
  if (original >= 1) return { score: original, method: samePhone ? "phone" : "name" };
  if (row.phone && phoneVariants(phone).includes(row.phone)) {
    return { score: 2.5, method: "phone_variant" };
  }
  const postal = place.location?.postalCode;
  const samePostal = Boolean(postal && row.postalCode && row.postalCode === postal);
  const number = streetNumber(place.location?.street);
  const sameNumber = Boolean(
    number && row.number && row.number.replace(/\D/g, "") === number.replace(/^0+/, ""),
  );
  if (samePostal && sameNumber && (shared >= 1 || placeWords.size === 0)) {
    return { score: 1.6, method: "address" };
  }
  if (samePostal && shared >= 1) return { score: 1.4, method: "postal_code" };
  const label = domainLabel(place.domain);
  if (label) {
    const inSite = [...rowWords].filter((word) => word.length >= 4 && label.includes(word));
    // Two words of the registry's name in the site, or one with a word of the map's name too.
    if (inSite.length >= 2 || (inSite.length === 1 && (shared >= 1 || samePostal))) {
      return { score: 1.2, method: "domain" };
    }
  }
  return { score: 0 };
}

/** How sure a registry row is the map's business; 1 or more is a match. */
export function matchScore(place: FoundCompany, row: CnpjBaseResult): number {
  return matchOf(place, row).score;
}

/**
 * ILIKE patterns for the base: the distinctive words of the name in order, and
 * each pair of the first three in either order, so an extra word on the map ("Dr.", the specialty) does not hide it.
 */
export function namePatterns(name: string): string[] {
  const words = nameWords(name).slice(0, 3);
  if (words.length === 0) return [];
  const patterns = new Set([`%${words.slice(0, 3).join("%")}%`]);
  for (let i = 0; i < words.length; i += 1) {
    for (let j = i + 1; j < words.length; j += 1) {
      patterns.add(`%${words[i]}%${words[j]}%`);
      patterns.add(`%${words[j]}%${words[i]}%`);
    }
  }
  return [...patterns];
}

/** The map's business with the registry's facts on top: CNPJ, activity, size, Simples, opening, the full address. */
function merged(place: FoundCompany, row: CnpjBaseResult, signal?: string): FoundCompany {
  const base = companyOfBase(row, signal);
  return {
    ...base,
    name: place.name,
    ...(place.domain ? { domain: place.domain } : {}),
    // The reason the source gave (a posting, an ad) stays: the registry's own is only for a signal the registry records.
    ...(place.evidence ? { evidence: place.evidence } : {}),
    location: { ...base.location, ...place.location },
    profile: { ...base.profile, ...place.profile },
  };
}

export type MapsFirstDeps = {
  prisma: Pick<
    PrismaClient,
    "$queryRaw" | "$executeRaw" | "discoveryCandidate" | "discoveryExclusion" | "targetAccount"
  >;
  /** Paid map (Apify). Omitted: only the self-hosted web source runs. */
  map?: MapSource | undefined;
  /**
   * The web, looked at before the map when the operator set a search key: the companies it finds go through the same
   * filters, and the map runs only when they are not enough.
   */
  web?: MapSource | undefined;
  /** The clock, for the search's time limit. */
  now?: () => number;
};

/** A map business's own key, so one listed again by a later run is not counted twice. */
function placeKey(place: FoundCompany): string {
  return (
    place.profile?.mapsUrl ??
    `${foldKey(place.name)}|${registryPhone(place.profile?.phone) ?? ""}|${place.domain ?? ""}`
  );
}

/** The city of the search a business is told in: its own, when the map says and it is of the same state. */
function cityOfPlace(place: FoundCompany, cities: City[]): City | undefined {
  const own = place.location?.city ?? place.city;
  const state = place.location?.state ?? place.state;
  const fallback = cities[0];
  if (!own) return fallback;
  const named = cities.find((city) => foldKey(city.name) === foldKey(own));
  if (named) return named;
  if (state && fallback && state !== fallback.state) return undefined;
  return { name: own, state: state ?? fallback?.state ?? "" };
}

/**
 * A search that asks what only a map shows (a site, a rating): the map lists the businesses of the activity, and each
 * one is told in the Federal Revenue's data by its phone, its name, its CEP, its address or its site. When the search
 * also asks registry facts (activity, size, Simples, MEI, opening date), only the businesses the registry confirms are
 * kept, with those facts.
 *
 * It looks until it has the number asked, in steps: the cities named; then, unless the search keeps to them, the
 * neighbor cities of the same metropolitan region; then the city again in the other words people use for the activity.
 * At most three map runs and about ninety seconds; each step's companies are handed over as soon as they are confirmed.
 */
export class MapsFirstDiscovery implements DiscoveryProvider {
  readonly name = "map";
  constructor(private readonly deps: MapsFirstDeps) {}

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const now = this.deps.now ?? Date.now;
    // The number asked for sizes the lists; `limit` is what the caller can take, which may be more.
    const wanted = scope?.target ?? limit;
    const perCompany =
      criteria.sizes?.length || criteria.mei !== undefined || criteria.simples !== undefined
        ? PLACES_PER_COMPANY_FILTERED
        : PLACES_PER_COMPANY;
    const deadline = now() + (scope?.deadlineMs ?? SEARCH_DEADLINE_MS);
    const cities = mapCities(criteria);
    const query = mapQuery(criteria);
    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    const found: FoundCompany[] = [];
    const left: Partial<Record<LeftReason, number>> = {};
    const leave = (reason: LeftReason) => {
      left[reason] = (left[reason] ?? 0) + 1;
    };
    const methods: Partial<Record<MatchMethod, number>> = {};
    const seenPlaces = new Set<string>();
    const seenRoots = new Set<string>();
    let returned = 0;
    let onMap = 0;
    let steps = 0;
    let delivered = 0;
    let fromWeb = 0;
    let mapReturned = 0;
    let widenedTo: string | undefined;
    const report = () =>
      onStats?.({
        returned,
        named: found.length,
        inPlace: found.length,
        left: { ...left },
        ...(widenedTo ? { widenedTo } : {}),
      });

    const step = async (request: {
      query: string;
      places: City[];
      perPlace: number;
      web?: MapSource;
    }) => {
      const web = request.web;
      if (!web) steps += 1;
      const label = request.places.map((city) => city.name).join(", ");
      await scope?.onProgress?.({ stage: "map", place: label });
      let places: FoundCompany[];
      try {
        places = web
          ? await web({ query: request.query, places: request.places, limit: request.perPlace })
          : await underCeiling(
              scope?.ceiling?.hold,
              scope?.ceiling?.organizationId,
              "apify",
              MAPS_RUN_COST_MICROS +
                request.perPlace * request.places.length * MAPS_PLACE_COST_MICROS,
              async (spend) => {
                const map = this.deps.map;
                if (!map) return [];
                const listed = await map({
                  query: request.query,
                  places: request.places,
                  limit: request.perPlace,
                  timeoutSeconds: Math.max(20, Math.floor((deadline - now()) / 1000)),
                });
                spend(MAPS_RUN_COST_MICROS + listed.length * MAPS_PLACE_COST_MICROS);
                return listed;
              },
            );
      } catch (error) {
        getLogger().warn(web ? "discovery web search failed" : "discovery map run failed", {
          name: error instanceof Error ? error.name : "unknown",
        });
        // The first map run failing with nothing found yet is the search failing; anything else only stops a step.
        // When the open web already ran, a failing paid map (no balance, not set up) never turns the search into an error.
        if (!web && !this.deps.web && steps === 1 && delivered === 0) throw error;
        return;
      }
      if (!web) {
        scope?.onProviderCost?.(
          "apify",
          MAPS_RUN_COST_MICROS + places.length * MAPS_PLACE_COST_MICROS,
        );
      }
      const fresh = places.filter((place) => {
        const key = placeKey(place);
        if (seenPlaces.has(key)) return false;
        seenPlaces.add(key);
        return true;
      });
      returned += fresh.length;
      if (!web) mapReturned += fresh.length;
      // What the map alone decides: the site, the rating, the reviews.
      const listed = fresh.filter((place) => {
        if (fitsProfile(place, { ...criteria, hasPhone: false })) return true;
        leave(mapMiss(place, criteria));
        return false;
      });
      onMap += listed.length;
      await scope?.onProgress?.({ stage: "registry", place: label });
      // Each business is told in the registry of its own city, so a neighbor's is not looked for in the core city.
      const byCity = new Map<string, { city: City; places: FoundCompany[] }>();
      for (const place of listed) {
        const city = cityOfPlace(place, request.places);
        if (!city) {
          leave("place");
          continue;
        }
        const key = `${city.state}|${foldKey(city.name)}`;
        const group = byCity.get(key) ?? { city, places: [] };
        group.places.push(place);
        byCity.set(key, group);
      }
      const batch: FoundCompany[] = [];
      for (const { city, places: group } of byCity.values()) {
        const confirmed = await confirmInRegistry(
          this.deps.prisma,
          group,
          city,
          criteria,
          known,
          leave,
          methods,
        );
        for (const company of confirmed) {
          // A page on the web may be a blog or a listing: only what the registry confirmed is a company.
          if (web && !company.cnpj) {
            leave("not_in_registry");
            continue;
          }
          const root = company.cnpj?.slice(0, 8);
          if (root && seenRoots.has(root)) continue;
          if (root) seenRoots.add(root);
          batch.push(company);
          if (web) fromWeb += 1;
        }
        getLogger().info("discovery cascade city", {
          city: city.name,
          state: city.state,
          mapListed: group.length,
          registryKept: confirmed.length,
        });
      }
      found.push(...batch);
      report();
      if (scope?.onFound && batch.length > 0) {
        const total = await scope.onFound(batch);
        delivered = typeof total === "number" ? total : found.length;
      } else if (!scope?.onFound) {
        delivered = found.length;
      }
    };

    const short = () => delivered < wanted;
    // Whether another map run pays for itself, judged on what the map alone gave.
    const pays = () =>
      mapReturned > 0 &&
      (Math.max(0, delivered - fromWeb) / mapReturned) * MAPS_COMPANY_VALUE_MICROS >=
        MAPS_PLACE_COST_MICROS * MAPS_WIDEN_MARGIN;
    const canStep = () => steps < MAX_MAP_STEPS && deadline - now() >= MIN_STEP_MS && pays();

    const perPlace = Math.min(
      MAX_PLACES_PER_RUN,
      Math.max(10, Math.ceil((wanted * perCompany) / Math.max(1, cities.length))),
    );
    if (!this.deps.web && !this.deps.map) {
      throw new Error("Discovery web search is not set up");
    }
    // 0. The web (SearXNG + Firecrawl), on the operator's own search key.
    if (this.deps.web) await step({ query, places: cities, perPlace, web: this.deps.web });
    // 1-3. The paid map stays dormant unless a map source was explicitly provided.
    if (this.deps.map && short()) await step({ query, places: cities, perPlace });
    // 2. The neighbor cities of the same metropolitan region, unless the search keeps to the cities named.
    const core = cities[0];
    const region = core && !criteria.strictPlace ? metroRegionOf(core.name, core.state) : undefined;
    if (this.deps.map && region && short() && canStep()) {
      const named = new Set(cities.map((city) => foldKey(city.name)));
      const excluded = new Set(
        (criteria.excludeCities ?? []).map((city) => foldKey(splitCityPlace(city).name)),
      );
      const neighbors = region.neighbors
        .map(splitCityPlace)
        .flatMap((city) => (city.state ? [{ name: city.name, state: city.state }] : []))
        .filter((city) => !named.has(foldKey(city.name)) && !excluded.has(foldKey(city.name)))
        .slice(0, MAX_NEIGHBORS);
      if (neighbors.length > 0) {
        widenedTo = region.name;
        await step({
          query,
          places: neighbors,
          perPlace: Math.min(
            30,
            Math.max(10, Math.ceil(((wanted - delivered) * perCompany) / neighbors.length)),
          ),
        });
      }
    }
    // 3. The city again, in the other words people use for the activity.
    const other = otherMapQuery(criteria, query);
    if (this.deps.map && core && other && short() && canStep()) {
      await step({
        query: other,
        places: [core],
        perPlace: Math.min(MAX_PLACES_PER_RUN, Math.max(20, (wanted - delivered) * perCompany * 2)),
      });
    }

    const viaOriginal = (methods.phone ?? 0) + (methods.name ?? 0);
    const matched = Object.values(methods).reduce((sum, count) => sum + (count ?? 0), 0);
    getLogger().info("discovery cascade", {
      cities: cities.length,
      query,
      steps,
      fromWeb,
      widenedTo: widenedTo ?? "",
      mapListed: returned,
      mapKept: onMap,
      kept: found.length,
      left: JSON.stringify(left),
    });
    getLogger().info("discovery match", {
      mapKept: onMap,
      matched,
      matchedByOriginalRules: viaOriginal,
      methods: JSON.stringify(methods),
      elapsedMs: (scope?.deadlineMs ?? SEARCH_DEADLINE_MS) - (deadline - now()),
    });
    report();
    return found.slice(0, limit * 2);
  }
}

/**
 * Tells each business a source listed in one city apart in the Federal Revenue's data, by its phone, its name, its
 * CEP, its address or its site, and keeps the ones that fit the search: with the registry's facts when it is found
 * there; only when registry facts were asked, the ones it confirms. What is left out is counted by reason, and what
 * told each business apart by method.
 */
export async function confirmInRegistry(
  prisma: MapsFirstDeps["prisma"],
  listed: FoundCompany[],
  city: { name?: string; state?: string },
  criteria: DiscoveryCriteria,
  known: ReadonlySet<string>,
  leave: (reason: LeftReason) => void,
  methods?: Partial<Record<MatchMethod, number>>,
): Promise<FoundCompany[]> {
  const registry = asksRegistry(criteria);
  const cnaes = subclassesOf(criteria.cnaes ?? []);
  // With no activity chosen, names are looked up only once their trigram indexes are built.
  const nameIndexed = cnaes.length === 0 && (await cnpjNameIndexReady(prisma));
  const extractedCnpjs = [
    ...new Set(
      listed
        .map((place) => place.cnpj?.replace(/\D/g, ""))
        .filter((cnpj): cnpj is string => Boolean(cnpj && cnpj.length === 14)),
    ),
  ];
  const [byCnpj, byPlace] = await Promise.all([
    extractedCnpjs.length > 0
      ? cnpjEstablishmentsByCnpjs(prisma, extractedCnpjs).catch((error) => {
          getLogger().warn("discovery exact cnpj match failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
          return [] as CnpjBaseResult[];
        })
      : Promise.resolve([] as CnpjBaseResult[]),
    cnpjCandidatesForPlaces(prisma, {
      ...(city.state ? { state: city.state } : {}),
      ...(city.name ? { cityKey: foldKey(city.name) } : {}),
      cnaes,
      anyCnae: criteria.cnaeScope !== "primary",
      phones: listed.flatMap((place) => phoneVariants(registryPhone(place.profile?.phone))),
      // ILIKE ignores case: each pattern once.
      namePatterns: [...new Set(listed.flatMap((place) => namePatterns(place.name)))],
      nameIndexed,
      postalCodes: listed
        .map((place) => place.location?.postalCode)
        .filter((code): code is string => Boolean(code)),
      limit: 2000,
    }).catch((error) => {
      getLogger().warn("discovery registry match failed", {
        name: error instanceof Error ? error.name : "unknown",
      });
      return [] as CnpjBaseResult[];
    }),
  ]);
  const seenRowCnpjs = new Set<string>();
  const rows: CnpjBaseResult[] = [];
  for (const row of [...byCnpj, ...byPlace]) {
    if (seenRowCnpjs.has(row.cnpj)) continue;
    seenRowCnpjs.add(row.cnpj);
    rows.push(row);
  }
  const kept: FoundCompany[] = [];
  for (const place of listed) {
    const best = rows
      .map((row) => ({ row, ...matchOf(place, row) }))
      .filter((candidate) => candidate.score >= 1)
      .sort((a, b) => b.score - a.score)[0];
    if (best?.method && methods) methods[best.method] = (methods[best.method] ?? 0) + 1;
    if (best && known.has(best.row.root)) {
      leave("known");
      continue;
    }
    // Registry facts asked keep only what the registry confirmed; the rest of the filters apply to everyone.
    if (registry && !best) {
      leave("not_in_registry");
      continue;
    }
    const company = best
      ? merged(place, best.row, criteria.signal)
      : { ...place, ...(city.state ? { state: place.state ?? city.state } : {}) };
    if (!fitsRegistry(company, criteria)) {
      leave(registryMiss(company, criteria));
      continue;
    }
    kept.push(company);
  }
  return kept;
}

/** Every seven-digit subclass a search's CNAE codes stand for: a code prefix stands for all the subclasses under it. */
export function subclassesOf(codes: string[]): string[] {
  return [
    ...new Set(
      codes.flatMap((raw) => {
        const code = raw.replace(/\D/g, "");
        if (!code) return [];
        return code.length === 7
          ? [code]
          : CNAE_SUBCLASSES.filter((item) => item.code.startsWith(code)).map((item) => item.code);
      }),
    ),
  ];
}

/** What a map listing lacked of what the search asked: a site, the rating, the reviews. */
function mapMiss(place: FoundCompany, criteria: DiscoveryCriteria): LeftReason {
  if (criteria.hasWebsite && !place.domain) return "no_site";
  if (criteria.minRating !== undefined && (place.profile?.rating ?? 0) < criteria.minRating)
    return "rating";
  return "reviews";
}

/** The first registry fact a company did not fit, in the order a person reads the filters. */
export function registryMiss(company: FoundCompany, criteria: DiscoveryCriteria): LeftReason {
  const profile = company.profile ?? {};
  const sizes = criteria.sizes ?? [];
  if (sizes.length > 0 && !sizes.some((size) => size.toLowerCase() === profile.size?.toLowerCase()))
    return "size";
  if (
    (criteria.capitalMin !== undefined && (profile.capital ?? -1) < criteria.capitalMin) ||
    (criteria.capitalMax !== undefined &&
      (profile.capital === undefined || profile.capital > criteria.capitalMax))
  ) {
    return "size";
  }
  if (criteria.simples !== undefined && profile.simples !== criteria.simples) return "simples";
  if (criteria.mei !== undefined && profile.mei !== criteria.mei) return "mei";
  if (
    (criteria.openedFrom && !(profile.openedAt && profile.openedAt >= criteria.openedFrom)) ||
    (criteria.openedTo && !(profile.openedAt && profile.openedAt <= criteria.openedTo))
  )
    return "opened";
  if (criteria.branch && profile.branch !== criteria.branch) return "branch";
  if (!inPlace(company, criteria)) return "place";
  if (criteria.hasWebsite && !company.domain) return "no_site";
  return "activity";
}
