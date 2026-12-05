import { createHash } from "node:crypto";
import type { DiscoveryCriteria } from "@althius/contracts";
import {
  adQueriesForCnaes,
  normalizeDomain,
  segmentAdQueries,
  segmentCnaes,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { findCachedScrapeRun, knownCnpjRoots, saveScrapeRunCache } from "@althius/db";
import {
  isOwnCompanyDomain,
  mapMetaAdsRows,
  NOT_OWN_SITE,
  type ScrapedCompanyItem,
  scrapedItemToFoundCompany,
} from "./discovery-actor-mappers.js";
import { DiscoveryActorRegistry } from "./discovery-actor-registry.js";
import { matchDiscoveryCompanies } from "./discovery-match.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { isoOf } from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import { linkedInAdLibrarySearchUrl } from "./meta-ad-library.js";
import { type MapsFirstDeps, mapCities, mapQuery } from "./platform-maps-discovery.js";
import { underCeiling } from "./provider-hold.js";

/** Primary Meta Ads Library actor: curious_coder (verified build + snake_case schema). */
export const ADS_ACTOR = "curious_coder~facebook-ads-library-scraper";
/** Primary LinkedIn Ad Library actor (skipDetails keeps the event price on the cheap list path). */
export const LINKEDIN_ADS_ACTOR = "silva95gustavo~linkedin-ad-library-scraper";
/** Official Transparency is primary; this actor is the fallback when Google throttles the public RPC. */
export const GOOGLE_ADS_ACTOR = "automation-lab~google-ads-transparency-center-scraper";
export function googleAdsInput(
  queries: string[],
  limit: number,
  country: string,
): Record<string, unknown> {
  return {
    queries: queries.filter(Boolean).slice(0, 3),
    advertiserIds: [],
    regionCode: (country || "BR").slice(0, 2).toUpperCase(),
    maxItems: Math.min(Math.max(limit, 5), 20),
  };
}
const ADS_PER_COMPANY = 4;
const ADS_PER_FILTERED_COMPANY = 10;
const MIN_ADS = 20;
const MIN_FILTERED_ADS = 40;
const MAX_ADS = 120;
const MAX_AD_URLS = 4;
const MAX_CHARGE_PER_ADS_RUN_USD = 0.75;
const FALLBACK_PHRASE = "Anúncio ativo na Meta";

export { NOT_OWN_SITE };

type Row = Record<string, unknown>;
const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const first = (...values: unknown[]) => values.map(text).find((value) => value !== undefined);

/** Meta Ads Library search URL for Brazil active ads matching query words. */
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

/** Legacy input builder kept exported for compatibility with apify~facebook-ads-scraper tests/callers. */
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

/** Secondary Meta Ads Library actor, used when the curious_coder input is rejected. */
export const FALLBACK_ADS_ACTOR = "apify~facebook-ads-scraper";

function adLibraryQueries(words: string | readonly string[]): string[] {
  return [
    ...new Set((typeof words === "string" ? [words] : words).map((w) => w.trim()).filter(Boolean)),
  ].slice(0, MAX_AD_URLS);
}

/**
 * Input for curious_coder~facebook-ads-library-scraper.
 * That actor expects `urls` / `count` / `scrapeAdDetails` / dotted scrapePageAds fields,
 * not the legacy startUrls/resultsLimit shape of apify~facebook-ads-scraper.
 */
export function curiousCoderAdsInput(
  words: string | readonly string[],
  limit: number,
  country = "BR",
): Record<string, unknown> {
  const queries = adLibraryQueries(words);
  const perUrl = Math.max(10, Math.ceil(limit / Math.max(1, queries.length)));
  return {
    urls: queries.map((query) => ({ url: adsLibraryUrl(query) })),
    count: queries.length <= 1 ? limit : perUrl,
    scrapeAdDetails: false,
    "scrapePageAds.activeStatus": "active",
    "scrapePageAds.countryCode": country,
  };
}

/**
 * Segment keyword pull: up to eight Ad Library search URLs, a few hundred active ads each.
 * Unlike curiousCoderAdsInput, this does not slice the keyword list down to four.
 */
export function curiousCoderSegmentAdsInput(
  words: readonly string[],
  perTerm: number,
  country = "BR",
): Record<string, unknown> {
  const queries = [...new Set(words.map((word) => word.trim()).filter(Boolean))].slice(0, 8);
  return {
    urls: queries.map((query) => ({ url: adsLibraryUrl(query) })),
    count: Math.max(10, perTerm),
    scrapeAdDetails: false,
    "scrapePageAds.activeStatus": "active",
    "scrapePageAds.countryCode": country,
  };
}

/** LinkedIn Ad Library actor input: search URLs, a small results cap, and no per-ad detail page. */
export function linkedInAdsInput(
  words: string | readonly string[],
  limit: number,
  country = "BR",
): Record<string, unknown> {
  const queries = [
    ...new Set((typeof words === "string" ? [words] : words).map((w) => w.trim()).filter(Boolean)),
  ].slice(0, MAX_AD_URLS);
  const perUrl = Math.max(5, Math.ceil(limit / Math.max(1, queries.length)));
  return {
    startUrls: queries.map((query) => ({ url: linkedInAdLibrarySearchUrl(query, country) })),
    resultsLimit: queries.length <= 1 ? Math.max(limit, 5) : perUrl,
    skipDetails: true,
  };
}

/** Maps a LinkedIn Ad Library row into FoundCompany. Prefer the payer legal name when present. */
export function companyOfLinkedInAd(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const name = first(
    item.paidBy,
    item.advertiserName,
    item.advertiser_name,
    item.companyName,
    item.name,
  );
  if (!name) return null;
  const click = first(item.clickUrl, item.click_url, item.landingUrl, item.website);
  let domain: string | undefined;
  if (click) {
    try {
      const host = new URL(click.startsWith("http") ? click : `https://${click}`).hostname
        .replace(/^www\./, "")
        .toLowerCase();
      if (host && !host.endsWith("linkedin.com") && !host.endsWith("licdn.com")) domain = host;
    } catch {
      domain = undefined;
    }
  }
  const headline = first(item.headline, item.body, item.title);
  const adId = first(item.adId, item.ad_id, item.id);
  const startedAt = isoOf(
    item.availability && typeof item.availability === "object"
      ? (item.availability as Row).start
      : item.start,
  );
  return {
    name,
    ...(domain ? { domain } : {}),
    country: "BR",
    evidence: {
      typeId: signalId,
      phrase: (headline ?? "Anúncio ativo no LinkedIn").slice(0, 300),
      source: "linkedin-ads",
      ...(adId ? { url: `https://www.linkedin.com/ad-library/detail/${adId}` } : {}),
      ...(startedAt ? { publishedAt: startedAt } : {}),
    },
  };
}

function siteOf(row: Row): string | undefined {
  const snapshot = record(row.snapshot);
  const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
  for (const candidate of [
    snapshot?.link_url,
    snapshot?.linkUrl,
    card?.link_url,
    card?.linkUrl,
    snapshot?.caption,
  ]) {
    const raw = typeof candidate === "string" ? candidate : undefined;
    const domain = raw ? (isOwnCompanyDomain(raw) ?? normalizeDomain(raw)) : null;
    if (domain && !NOT_OWN_SITE.test(domain) && isOwnCompanyDomain(domain)) return domain;
  }
  return undefined;
}

/** Maps a Meta ad row into FoundCompany while stripping raw ad body copy. */
export function companyOfMetaAd(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const snapshot = record(item.snapshot);
  const name = first(snapshot?.page_name, snapshot?.pageName, item.page_name, item.pageName);
  if (!name) return null;
  const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
  const headline = first(snapshot?.title, card?.title);
  const archiveId = first(item.ad_archive_id, item.adArchiveID, item.adArchiveId);
  const startedAt = isoOf(item.start_date_formatted ?? item.startDateFormatted);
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

export function companyOfGoogleAd(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  const advertiser = record(item.advertiser);
  const name = first(
    item.advertiserName,
    item.advertiser_name,
    advertiser?.name,
    advertiser?.advertiserName,
    item.page_name,
    item.name,
    item.brand,
  );
  if (!name) return null;
  const domain =
    siteOf(item) ??
    (first(item.landingDomain, item.domain, item.website, advertiser?.domain)
      ? (normalizeDomain(
          String(first(item.landingDomain, item.domain, item.website, advertiser?.domain)),
        ) ?? undefined)
      : undefined);
  const url = first(
    item.adUrl,
    item.url,
    item.sourceUrl,
    item.creativeUrl,
    item.adsTransparencyUrl,
    item.link,
  );
  return {
    name,
    ...(domain ? { domain } : {}),
    country: first(item.regionCode, item.country) ?? "BR",
    evidence: {
      typeId: signalId,
      phrase: (
        first(item.headline, item.title, item.format) ?? "Anúncio ativo no Google Ads Transparency"
      ).slice(0, 300),
      source: "anuncios",
      ...(url ? { url } : {}),
    },
  };
}

/** Picks up to four concise 1-to-2-word Portuguese search queries suited to Meta Ads Library search. */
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

export function adsQueryOf(criteria: DiscoveryCriteria): string {
  return adsQueriesOf(criteria)[0] ?? mapQuery(criteria);
}

type AdsPrisma = MapsFirstDeps["prisma"] &
  Partial<
    Pick<
      PrismaClient,
      | "discoveryActor"
      | "discoveryScrapeRun"
      | "discoveryEntity"
      | "domainOwner"
      | "discoveryMatchEvent"
    >
  >;

/**
 * Companies running Meta ads via DB-configurable Apify actors (`discovery_actors`), 24h scrape cache
 * (`discovery_scrape_runs`), and layered Federal Revenue matching (`discovery_match`). Never accepts candidates
 * without an active CNPJ.
 */
export class PlatformAdsDiscovery implements DiscoveryProvider {
  readonly name = "ads";
  private readonly registry: DiscoveryActorRegistry;

  constructor(
    private readonly deps: {
      prisma: AdsPrisma;
      token: () => Promise<string | undefined>;
      fetcher?: typeof fetch;
      actorId?: string;
      rdapEnabled?: boolean;
      fetchHtml?: (url: string) => Promise<string | null>;
    },
  ) {
    this.registry = new DiscoveryActorRegistry({
      ...(deps.prisma?.discoveryActor ? { discoveryActor: deps.prisma.discoveryActor } : {}),
    });
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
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
    const requiresRegistry =
      explicitCities || Boolean(registryCriteria.cnaes?.length || registryCriteria.sizes?.length);
    const wanted = scope?.target ?? limit;
    const asked = Math.min(
      MAX_ADS,
      Math.max(
        requiresRegistry ? MIN_FILTERED_ADS : MIN_ADS,
        wanted * (requiresRegistry ? ADS_PER_FILTERED_COMPANY : ADS_PER_COMPANY),
      ),
    );

    const searchQueries = adsQueriesOf(criteria).slice(0, MAX_AD_URLS);
    const signal = criteria.signal ?? "anuncios-meta";
    const urls = searchQueries.map((q) =>
      signal === "anuncios-linkedin"
        ? linkedInAdLibrarySearchUrl(q, criteria.country ?? "BR")
        : adsLibraryUrl(q),
    );
    const perUrlLimit = Math.max(10, Math.ceil(asked / Math.max(1, urls.length)));
    const queryHash = createHash("sha256")
      .update(JSON.stringify({ signal, urls, limit: perUrlLimit, country: criteria.country }))
      .digest("hex")
      .slice(0, 32);

    await scope?.onProgress?.({ stage: "scrape", place: searchQueries.join(", ") });

    let scrapedItems: ScrapedCompanyItem[] = [];
    let returnedCount = 0;
    let activeActorId = this.deps.actorId ?? ADS_ACTOR;
    let fromScrapeCache = false;

    const cachedScrape = this.deps.prisma.discoveryScrapeRun
      ? await findCachedScrapeRun(
          { discoveryScrapeRun: this.deps.prisma.discoveryScrapeRun },
          signal,
          queryHash,
        ).catch(() => null)
      : null;

    if (cachedScrape && Array.isArray(cachedScrape.itemsJson)) {
      scrapedItems = cachedScrape.itemsJson as unknown as ScrapedCompanyItem[];
      returnedCount = cachedScrape.itemCount;
      activeActorId = cachedScrape.actorId;
      fromScrapeCache = true;
    } else {
      if (scope?.maxSpendBrlMicros !== undefined && scope.maxSpendBrlMicros <= 0) {
        throw new EnrichmentCallError("limit_reached", "Round cost limit reached");
      }
      const runRes = await underCeiling(
        scope?.ceiling?.hold,
        scope?.ceiling?.organizationId,
        "apify",
        Math.round(MAX_CHARGE_PER_ADS_RUN_USD * 1_000_000),
        async (spend) => {
          const out = await this.registry.runSignal({
            signal,
            token,
            variables: {
              urls,
              queries: searchQueries,
              limit: perUrlLimit,
              country: criteria.country,
            },
            maxChargeUsd: MAX_CHARGE_PER_ADS_RUN_USD,
            ...(this.deps.actorId ? { overrideActorId: this.deps.actorId } : {}),
            ...(this.deps.fetcher ? { fetcher: this.deps.fetcher } : {}),
          });
          spend(out.costMicros);
          return out;
        },
      );
      if (runRes.costMicros > 0) {
        scope?.onProviderCost?.("apify", runRes.costMicros);
      }
      scrapedItems = runRes.items;
      // Fallback mapper compatibility when custom override rows come in raw Meta format
      if (scrapedItems.length === 0 && runRes.rows.length > 0) {
        scrapedItems = mapMetaAdsRows(runRes.rows, signal);
      }
      returnedCount = runRes.rows.length;
      activeActorId = runRes.actorId;
      if (this.deps.prisma.discoveryScrapeRun && scrapedItems.length > 0) {
        await saveScrapeRunCache(
          { discoveryScrapeRun: this.deps.prisma.discoveryScrapeRun },
          {
            signal,
            actorId: activeActorId,
            queryHash,
            queryText: searchQueries.join(" | "),
            itemsJson: scrapedItems as unknown as Parameters<
              typeof saveScrapeRunCache
            >[1]["itemsJson"],
            itemCount: returnedCount,
            costMicros: runRes.costMicros,
            fromBuild: runRes.build,
            ttlHours: 24,
          },
        ).catch(() => undefined);
      }
    }

    // Deduplicate scraped advertisers, preferring entries with own domains and newest ads
    const advertisers = new Map<string, ScrapedCompanyItem>();
    for (const item of scrapedItems) {
      const kept = advertisers.get(item.advertiserKey);
      if (!kept || (item.evidence.publishedAt ?? "") > (kept.evidence.publishedAt ?? "")) {
        advertisers.set(
          item.advertiserKey,
          kept?.domain && !item.domain
            ? { ...item, domain: kept.domain, domainOrigin: kept.domainOrigin }
            : item,
        );
      }
    }
    const uniqueAdvertisers = [...advertisers.values()];

    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    const places: { name?: string; state?: string }[] = explicitCities
      ? mapCities(registryCriteria)
      : [{ ...(criteria.state ? { state: criteria.state } : {}) }];

    const verifiedFound: FoundCompany[] = [];
    const unconfirmedFound: FoundCompany[] = [];
    let remaining = uniqueAdvertisers;
    let lastLeft: Partial<Record<LeftReason, number>> = {};
    let totalHigh = 0;
    let totalMedium = 0;
    let totalLow = 0;
    let cacheHits = fromScrapeCache ? uniqueAdvertisers.length : 0;

    for (const place of places) {
      if (remaining.length === 0) break;
      await scope?.onProgress?.({
        stage: "match",
        place: place.name ?? place.state ?? "Brasil",
      });
      const matchRes = await matchDiscoveryCompanies({
        prisma: this.deps.prisma,
        criteria: registryCriteria,
        items: remaining,
        place,
        spaceId: scope?.spaceId,
        roundId: scope?.roundId,
        actorId: activeActorId,
        rdapEnabled: this.deps.rdapEnabled ?? false,
        includeUnconfirmedMedium: true,
        ...(this.deps.fetchHtml ? { fetchHtml: this.deps.fetchHtml } : {}),
        knownRoots: known,
        onStats: (mStats) => {
          lastLeft = mStats.left;
          totalHigh += mStats.high;
          totalMedium += mStats.medium;
          totalLow += mStats.low;
          if (!fromScrapeCache) cacheHits += mStats.fromCache;
        },
      });
      verifiedFound.push(...matchRes.verified);
      unconfirmedFound.push(...matchRes.unconfirmed);
      const taken = new Set(
        [...matchRes.verified, ...matchRes.unconfirmed].map((c) => c.name.toLowerCase()),
      );
      remaining = remaining.filter((item) => !taken.has(item.name.toLowerCase()));
    }

    await scope?.onProgress?.({ stage: "validate", place: "Receita Federal" });

    // Only companies with an active CNPJ pass into results; verified ("high") always precede medium "marca/produto".
    const results = [...verifiedFound, ...unconfirmedFound].filter((c) => Boolean(c.cnpj));
    onStats?.({
      returned: returnedCount,
      named: scrapedItems.length,
      inPlace: results.length,
      left: lastLeft,
      matchedHigh: totalHigh,
      matchedMedium: totalMedium,
      matchedLow: totalLow,
      fromCache: cacheHits,
    });
    return results.slice(0, limit * 2);
  }
}

void scrapedItemToFoundCompany;
