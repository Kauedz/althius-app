import type { DiscoveryCriteria } from "@althius/contracts";
import { BRAZIL_STATES, normalizeDomain, splitCityPlace } from "@althius/contracts";
import { CNAE_SUBCLASSES, cnaeByCode } from "@althius/contracts/cnae-catalog";
import type { CnpjBaseResult, PrismaClient } from "@althius/db";
import { cnpjCandidatesForPlaces, knownCnpjRoots } from "@althius/db";
import { getLogger } from "@althius/logging";
import { runApifyActor } from "./apify-client.js";
import { companyOfBase, foldKey } from "./cnpj-base.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchStats,
} from "./discovery-provider.js";
import { fitsProfile, fitsRegistry, inPlace, stateCodeOf } from "./discovery-provider.js";

/** The map actor: businesses of a search in a place, with site, phone, address and rating. */
export const MAPS_ACTOR = "compass~crawler-google-places";
/** The most places one run of one city lists. */
const MAX_PLACES_PER_RUN = 60;
/** The most cities one search runs the map in. */
const MAX_MAP_CITIES = 6;
/** What one run of the map may cost at most, in US dollars: the least the service accepts. It bills only the places listed. */
const MAX_CHARGE_PER_MAP_RUN_USD = 0.5;
const MAP_TIMEOUT_SECONDS = 120;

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

/** Lists the businesses of one search in one city, through the platform's own map service. */
export type MapSource = (request: {
  query: string;
  city: { name: string; state: string };
  limit: number;
}) => Promise<FoundCompany[]>;

/** The map through the platform's key: the Althius intelligence, paid by credits, never the workspace's own apps. */
export function platformMapSource(deps: {
  token: () => Promise<string | undefined>;
  fetcher?: typeof fetch;
}): MapSource {
  return async ({ query, city, limit }) => {
    const token = await deps.token();
    if (!token) throw new Error("Discovery map is not set up");
    const stateName = BRAZIL_STATES.find((state) => state.code === city.state)?.name ?? city.state;
    const rows = await runApifyActor({
      token,
      actorId: MAPS_ACTOR,
      input: {
        searchStringsArray: [query],
        locationQuery: `${city.name}, ${stateName}, Brasil`,
        maxCrawledPlacesPerSearch: Math.min(MAX_PLACES_PER_RUN, Math.max(5, limit)),
        language: "pt-BR",
        countryCode: "br",
        skipClosedPlaces: true,
        scrapePlaceDetailPage: false,
        scrapeContacts: false,
        maxReviews: 0,
        maxImages: 0,
      },
      timeoutSeconds: MAP_TIMEOUT_SECONDS,
      maxChargeUsd: MAX_CHARGE_PER_MAP_RUN_USD,
      ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
    });
    return rows.map(companyOfMapRow).filter((company): company is FoundCompany => company !== null);
  };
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
  ].map((word) => foldKey(word)),
);

export function nameWords(name: string): string[] {
  return foldKey(name)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((word) => word.length >= 3 && !COMMON_WORDS.has(word));
}

/** How sure a registry row is the map's business: the same phone is enough; else the distinctive words must agree. */
export function matchScore(place: FoundCompany, row: CnpjBaseResult): number {
  const phone = registryPhone(place.profile?.phone);
  const samePhone = Boolean(phone && row.phone && row.phone === phone);
  const placeWords = new Set(nameWords(place.name));
  const rowWords = new Set([...nameWords(row.tradeName ?? ""), ...nameWords(row.legalName ?? "")]);
  const shared = [...placeWords].filter((word) => rowWords.has(word)).length;
  const nameScore =
    placeWords.size > 0 && shared >= Math.min(2, placeWords.size)
      ? 1 + shared / placeWords.size
      : 0;
  return (samePhone ? 3 : 0) + nameScore;
}

/** ILIKE patterns for the base: the distinctive words of the name, in order, in capitals as the registry writes. */
function namePattern(name: string): string | undefined {
  const words = nameWords(name).slice(0, 3);
  return words.length > 0 ? `%${words.join("%")}%` : undefined;
}

/** The map's business with the registry's facts on top: CNPJ, activity, size, Simples, opening, the full address. */
function merged(place: FoundCompany, row: CnpjBaseResult, signal?: string): FoundCompany {
  const base = companyOfBase(row, signal);
  return {
    ...base,
    name: place.name,
    ...(place.domain ? { domain: place.domain } : {}),
    location: { ...base.location, ...place.location },
    profile: { ...base.profile, ...place.profile },
  };
}

export type MapsFirstDeps = {
  prisma: Pick<
    PrismaClient,
    "$queryRaw" | "$executeRaw" | "discoveryCandidate" | "discoveryExclusion" | "targetAccount"
  >;
  map: MapSource;
};

/**
 * A search that asks what only a map shows (a site, a rating): the map lists the businesses of the activity in each city,
 * and each one is told in the Federal Revenue's data by its phone or its name. When the search also asks registry facts
 * (activity, size, Simples, MEI, opening date), only the businesses the registry confirms are kept, with those facts.
 */
export class MapsFirstDiscovery implements DiscoveryProvider {
  constructor(private readonly deps: MapsFirstDeps) {}

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: { spaceId: string },
  ): Promise<FoundCompany[]> {
    const cities = mapCities(criteria);
    const query = mapQuery(criteria);
    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    const share = Math.max(5, Math.ceil((limit * 2) / Math.max(1, cities.length)));
    const runs = await Promise.all(
      cities.map(async (city) => {
        try {
          return { city, places: await this.deps.map({ query, city, limit: share }) };
        } catch (error) {
          getLogger().warn("discovery map run failed", {
            name: error instanceof Error ? error.name : "unknown",
          });
          if (cities.length === 1) throw error;
          return { city, places: [] as FoundCompany[] };
        }
      }),
    );
    const found: FoundCompany[] = [];
    const left: Partial<Record<LeftReason, number>> = {};
    const leave = (reason: LeftReason) => {
      left[reason] = (left[reason] ?? 0) + 1;
    };
    let returned = 0;
    let onMap = 0;
    for (const { city, places } of runs) {
      returned += places.length;
      // What the map alone decides: the site, the rating, the reviews.
      const listed = places.filter((place) => {
        if (fitsProfile(place, { ...criteria, hasPhone: false })) return true;
        leave(mapMiss(place, criteria));
        return false;
      });
      onMap += listed.length;
      const confirmed = await confirmInRegistry(
        this.deps.prisma,
        listed,
        city,
        criteria,
        known,
        leave,
      );
      getLogger().info("discovery cascade city", {
        city: city.name,
        state: city.state,
        mapListed: places.length,
        mapKept: listed.length,
        registryKept: confirmed.length,
      });
      found.push(...confirmed);
    }
    getLogger().info("discovery cascade", {
      cities: cities.length,
      query,
      mapListed: returned,
      mapKept: onMap,
      kept: found.length,
      left: JSON.stringify(left),
    });
    onStats?.({ returned, named: found.length, inPlace: found.length, left });
    return found.slice(0, limit * 2);
  }
}

/**
 * Tells each business a source listed in one city apart in the Federal Revenue's data, by its phone or its name, and
 * keeps the ones that fit the search: with the registry's facts when it is found there; only when registry facts were
 * asked, the ones it confirms. What is left out is counted by reason.
 */
export async function confirmInRegistry(
  prisma: MapsFirstDeps["prisma"],
  listed: FoundCompany[],
  city: { name: string; state: string },
  criteria: DiscoveryCriteria,
  known: ReadonlySet<string>,
  leave: (reason: LeftReason) => void,
): Promise<FoundCompany[]> {
  const registry = asksRegistry(criteria);
  const rows = await cnpjCandidatesForPlaces(prisma, {
    state: city.state,
    cityKey: foldKey(city.name),
    cnaes: subclassesOf(criteria.cnaes ?? []),
    anyCnae: criteria.cnaeScope !== "primary",
    phones: listed
      .map((place) => registryPhone(place.profile?.phone))
      .filter((phone): phone is string => Boolean(phone)),
    namePatterns: listed
      .map((place) => namePattern(place.name))
      .filter((pattern): pattern is string => Boolean(pattern))
      .flatMap((pattern) => [pattern, pattern.toUpperCase()]),
    limit: 2000,
  }).catch((error) => {
    getLogger().warn("discovery registry match failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return [] as CnpjBaseResult[];
  });
  const kept: FoundCompany[] = [];
  for (const place of listed) {
    const best = rows
      .map((row) => ({ row, score: matchScore(place, row) }))
      .filter((candidate) => candidate.score >= 1)
      .sort((a, b) => b.score - a.score)[0]?.row;
    if (best && known.has(best.root)) {
      leave("known");
      continue;
    }
    // Registry facts asked keep only what the registry confirmed; the rest of the filters apply to everyone.
    if (registry && !best) {
      leave("not_in_registry");
      continue;
    }
    const company = best
      ? merged(place, best, criteria.signal)
      : { ...place, state: place.state ?? city.state };
    if (!fitsRegistry(company, criteria)) {
      leave(registryMiss(company, criteria));
      continue;
    }
    kept.push(company);
  }
  return kept;
}

/** Every seven-digit subclass a search's CNAE codes stand for: a code prefix stands for all the subclasses under it. */
function subclassesOf(codes: string[]): string[] {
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
