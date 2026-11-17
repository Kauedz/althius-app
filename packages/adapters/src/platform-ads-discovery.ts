import type { DiscoveryCriteria } from "@althius/contracts";
import {
  adQueriesForCnaes,
  normalizeDomain,
  segmentAdQueries,
  segmentCnaes,
} from "@althius/contracts";
import { knownCnpjRoots } from "@althius/db";
import { runApifyActor } from "./apify-client.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { isoOf } from "./discovery-provider.js";
import {
  asksRegistry,
  confirmInRegistry,
  type MapsFirstDeps,
  mapCities,
  mapQuery,
} from "./platform-maps-discovery.js";
import { underCeiling } from "./provider-hold.js";

/** The Meta ads library actor: Apify's own, the most used of its kind in the store. */
export const ADS_ACTOR = "apify~facebook-ads-scraper";
/** What the service billed on 12/11/2026 for each ad listed, in millionths of a US dollar (the lowest plan's price). */
const ADS_AD_COST_MICROS = 5_800;
/** Ads listed for each company asked: a company often runs several, and not every advertiser is in the registry. */
const ADS_PER_COMPANY = 4;
/** When size/CNAE/city registry filters narrow the funnel (~80% of CNPJs are ME/MEI), pull more ads per company. */
const ADS_PER_FILTERED_COMPANY = 10;
const MIN_ADS = 20;
const MIN_FILTERED_ADS = 40;
const MAX_ADS = 120;
const MAX_AD_URLS = 4;
const ADS_TIMEOUT_SECONDS = 120;
/** What one run may cost at most, in US dollars: the service bills only the ads it lists. */
const MAX_CHARGE_PER_ADS_RUN_USD = 0.75;
/** The ad text is never kept, since it can name people or carry a phone: a short fallback says what it is. */
const FALLBACK_PHRASE = "Anúncio ativo na Meta";

type Row = Record<string, unknown>;

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const first = (...values: unknown[]) => values.map(text).find((value) => value !== undefined);

/** The Meta ads library's search of the ads running in Brazil now for some words. */
export function adsLibraryUrl(words: string): string {
  const query = new URLSearchParams({
    active_status: "active",
    ad_type: "all",
    country: "BR",
    q: words,
    search_type: "keyword_unordered",
    media_type: "all",
  });
  return `https://www.facebook.com/ads/library/?${query.toString()}`;
}

/** What the actor is asked: the search's ads, only the active ones, distributing resultsLimit across each startUrl. */
export function adsInput(
  words: string | readonly string[],
  limit: number,
): Record<string, unknown> {
  const queries = [
    ...new Set((typeof words === "string" ? [words] : words).map((w) => w.trim()).filter(Boolean)),
  ].slice(0, MAX_AD_URLS);
  const perUrl = Math.max(10, Math.ceil(limit / Math.max(1, queries.length)));
  return {
    startUrls: queries.map((query) => ({ url: adsLibraryUrl(query) })),
    resultsLimit: queries.length <= 1 ? limit : perUrl,
    activeStatus: "active",
    isDetailsPerAd: false,
    includeAboutPage: false,
  };
}

/** Sites an ad links to that say nothing of the advertiser's own: social networks, chat and link pages. */
const NOT_OWN_SITE =
  /(^|\.)(facebook|instagram|fb|wa|whatsapp|linktr|linktree|bit|t|youtube|tiktok)\.(com|me|ee|ly|co)(\.br)?$/;

function siteOf(row: Row): string | undefined {
  const snapshot = record(row.snapshot);
  const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
  for (const candidate of [snapshot?.linkUrl, card?.linkUrl, snapshot?.caption]) {
    const domain = typeof candidate === "string" ? normalizeDomain(candidate) : null;
    if (domain && !NOT_OWN_SITE.test(domain)) return domain;
  }
  return undefined;
}

/**
 * One ad of the library as the company that runs it, with its evidence: the ad's headline (never its text), the page
 * of the ad in the library and the day it started. The advertiser is a page, so it has a name and maybe a site, and no
 * place.
 */
export function companyOfMetaAd(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const snapshot = record(item.snapshot);
  const name = first(snapshot?.pageName, item.pageName);
  if (!name) return null;
  const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
  const headline = first(snapshot?.title, card?.title);
  const archiveId = first(item.adArchiveID, item.adArchiveId);
  const startedAt = isoOf(item.startDateFormatted);
  const domain = siteOf(item);
  return {
    name,
    ...(domain ? { domain } : {}),
    country: "BR",
    evidence: {
      typeId: signalId,
      phrase: (headline ?? FALLBACK_PHRASE).slice(0, 300),
      source: "anuncios",
      ...(archiveId ? { url: `https://www.facebook.com/ads/library/?id=${archiveId}` } : {}),
      ...(startedAt ? { publishedAt: startedAt } : {}),
    },
  };
}

/** The key that tells one advertiser from another across its ads. */
function advertiserKey(row: unknown, company: FoundCompany): string {
  const item = record(row);
  return (
    first(item?.pageID, item?.pageId, record(item?.snapshot)?.pageId) ?? company.name.toLowerCase()
  );
}

/**
 * Picks up to four concise 1-to-2-word Portuguese search queries suited to Meta Ads Library search instead of
 * stuffing many words into one URL (Facebook AND-joins space-separated words in `q=`).
 */
export function adsQueriesOf(criteria: DiscoveryCriteria): string[] {
  const explicit = criteria.query ?? criteria.technology;
  if (explicit) return [explicit];
  if (criteria.cnaes?.length) {
    const fromCnaes = adQueriesForCnaes(criteria.cnaes, MAX_AD_URLS);
    if (fromCnaes.length > 0) return fromCnaes;
  }
  const fromSegment = segmentAdQueries(criteria.segment);
  if (fromSegment.length > 0) return [...fromSegment].slice(0, MAX_AD_URLS);
  return [criteria.industry ?? mapQuery(criteria)];
}

/** Primary concise keyword phrase for Meta Ads Library search. */
export function adsQueryOf(criteria: DiscoveryCriteria): string {
  return adsQueriesOf(criteria)[0] ?? mapQuery(criteria);
}

/**
 * Companies running ads now for the words of a search, from Meta's ads library through the platform's own key. When a
 * city is named, each advertiser is confirmed in the Federal Revenue's data there; when searching nationwide or by
 * state, a fast trigram lookup across the registry avoids limiting results to a few capitals.
 */
export class PlatformAdsDiscovery implements DiscoveryProvider {
  constructor(
    private readonly deps: {
      prisma: MapsFirstDeps["prisma"];
      token: () => Promise<string | undefined>;
      fetcher?: typeof fetch;
      actorId?: string;
    },
  ) {}

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    // Ads are found by words, segment, or CNAE activity: without any of them there is nothing to search.
    if (
      !criteria.query &&
      !criteria.industry &&
      !criteria.technology &&
      !criteria.segment &&
      (criteria.cnaes?.length ?? 0) === 0
    ) {
      onStats?.({ returned: 0, named: 0, inPlace: 0 });
      return [];
    }
    const token = await this.deps.token();
    if (!token) throw new Error("Discovery ads is not set up");
    const segCnaes = !criteria.cnaes?.length ? [...segmentCnaes(criteria.segment)] : [];
    const registryCriteria: DiscoveryCriteria =
      segCnaes.length > 0 ? { ...criteria, cnaes: segCnaes } : criteria;
    const explicitCities = Boolean(criteria.city || (criteria.cities?.length ?? 0) > 0);
    const requiresRegistry = asksRegistry(registryCriteria) || explicitCities;
    const wanted = scope?.target ?? limit;
    const perCompany = requiresRegistry ? ADS_PER_FILTERED_COMPANY : ADS_PER_COMPANY;
    const minAds = requiresRegistry ? MIN_FILTERED_ADS : MIN_ADS;
    const asked = Math.min(MAX_ADS, Math.max(minAds, wanted * perCompany));
    const searchQueries = adsQueriesOf(criteria);
    // The run may bill up to its limit: that much room is kept under the monthly ceiling, and the cost replaces it.
    const rows = await underCeiling(
      scope?.ceiling?.hold,
      scope?.ceiling?.organizationId,
      "apify",
      Math.round(MAX_CHARGE_PER_ADS_RUN_USD * 1_000_000),
      async (spend) => {
        const found = await runApifyActor({
          token,
          actorId: this.deps.actorId ?? ADS_ACTOR,
          input: adsInput(searchQueries, asked),
          timeoutSeconds: ADS_TIMEOUT_SECONDS,
          maxChargeUsd: MAX_CHARGE_PER_ADS_RUN_USD,
          ...(this.deps.fetcher ? { fetcher: this.deps.fetcher } : {}),
        });
        spend(found.length * ADS_AD_COST_MICROS);
        return found;
      },
    );
    scope?.onProviderCost?.("apify", rows.length * ADS_AD_COST_MICROS);
    const signal = criteria.signal ?? "anuncios-meta";

    // An advertiser counts once, with its most recent ad as the evidence.
    const advertisers = new Map<string, FoundCompany>();
    let named = 0;
    for (const row of rows) {
      const company = companyOfMetaAd(row, signal);
      if (!company) continue;
      named += 1;
      const key = advertiserKey(row, company);
      const kept = advertisers.get(key);
      if (!kept || (company.evidence?.publishedAt ?? "") > (kept.evidence?.publishedAt ?? "")) {
        advertisers.set(
          key,
          kept?.domain && !company.domain ? { ...company, domain: kept.domain } : company,
        );
      }
    }
    const companies = [...advertisers.values()];

    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    const places: { name?: string; state?: string }[] = explicitCities
      ? mapCities(registryCriteria)
      : [{ ...(criteria.state ? { state: criteria.state } : {}) }];

    const found: FoundCompany[] = [];
    let remaining = companies;
    let left: Partial<Record<LeftReason, number>> = {};
    for (const place of places) {
      if (remaining.length === 0) break;
      const passLeft: Partial<Record<LeftReason, number>> = {};
      const kept = await confirmInRegistry(
        this.deps.prisma,
        remaining,
        place,
        registryCriteria,
        known,
        (reason) => {
          passLeft[reason] = (passLeft[reason] ?? 0) + 1;
        },
      );
      const accepted = kept.filter(
        (company) => Boolean(company.cnpj) || (!requiresRegistry && Boolean(company.domain)),
      );
      if (kept.length > accepted.length) {
        passLeft.not_in_registry = (passLeft.not_in_registry ?? 0) + kept.length - accepted.length;
      }
      found.push(...accepted);
      const taken = new Set(accepted.map((company) => company.name.toLowerCase()));
      remaining = remaining.filter((company) => !taken.has(company.name.toLowerCase()));
      left = passLeft;
    }
    onStats?.({ returned: rows.length, named, inPlace: found.length, left });
    return found.slice(0, limit * 2);
  }
}
