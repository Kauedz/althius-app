import type { DiscoveryCriteria } from "@althius/contracts";
import { normalizeDomain } from "@althius/contracts";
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
const MIN_ADS = 20;
const MAX_ADS = 100;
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

/** What the actor is asked: the search's ads, only the active ones, without the extra detail it bills apart. */
export function adsInput(words: string, limit: number): Record<string, unknown> {
  return {
    startUrls: [{ url: adsLibraryUrl(words) }],
    resultsLimit: limit,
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
 * Companies running ads now for the words of a search, from Meta's ads library through the platform's own key. An
 * advertiser has no place and no CNPJ, so each one is told apart in the Federal Revenue's data in the cities of the
 * search, and is kept only when it is found there: the place and the registry filters apply to it.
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
    // Ads are found by words: without the activity named there is nothing to look for.
    if (
      !criteria.query &&
      !criteria.industry &&
      !criteria.technology &&
      (criteria.cnaes?.length ?? 0) === 0
    ) {
      onStats?.({ returned: 0, named: 0, inPlace: 0 });
      return [];
    }
    const token = await this.deps.token();
    if (!token) throw new Error("Discovery ads is not set up");
    const wanted = scope?.target ?? limit;
    const asked = Math.min(MAX_ADS, Math.max(MIN_ADS, wanted * ADS_PER_COMPANY));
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
          input: adsInput(mapQuery(criteria), asked),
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
    // The place is told by the registry: an advertiser is checked city by city, and kept in the first city that has it.
    const found: FoundCompany[] = [];
    let remaining = companies;
    let left: Partial<Record<LeftReason, number>> = {};
    for (const city of mapCities(criteria)) {
      if (remaining.length === 0) break;
      const passLeft: Partial<Record<LeftReason, number>> = {};
      const kept = await confirmInRegistry(
        this.deps.prisma,
        remaining,
        city,
        criteria,
        known,
        (reason) => {
          passLeft[reason] = (passLeft[reason] ?? 0) + 1;
        },
      );
      // With no registry fact asked, a company the registry does not know is kept in the city by default; an
      // advertiser has no place of its own, so only one the registry confirmed counts.
      const confirmed = kept.filter((company) => company.cnpj);
      if (kept.length > confirmed.length) {
        passLeft.not_in_registry = (passLeft.not_in_registry ?? 0) + kept.length - confirmed.length;
      }
      found.push(...confirmed);
      const taken = new Set(confirmed.map((company) => company.name.toLowerCase()));
      remaining = remaining.filter((company) => !taken.has(company.name.toLowerCase()));
      // What is left out is what the last city did not keep.
      left = passLeft;
    }
    onStats?.({ returned: rows.length, named, inPlace: found.length, left });
    return found.slice(0, limit * 2);
  }
}
