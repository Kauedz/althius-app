import { createHash } from "node:crypto";
import type { DiscoveryCriteria } from "@althius/contracts";
import { BRAZIL_STATES, segmentCnaes } from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import { findCachedScrapeRun, knownCnpjRoots, saveScrapeRunCache } from "@althius/db";
import { getLogger } from "@althius/logging";
import { companyOfGupyJob, gupyDiscoveryInput } from "./composio-apify-discovery.js";
import {
  linkedinJobsSearchUrls,
  mapGupyJobRows,
  mapLinkedinJobRows,
  type ScrapedCompanyItem,
} from "./discovery-actor-mappers.js";
import { actorFamily, DiscoveryActorRegistry } from "./discovery-actor-registry.js";
import { matchDiscoveryCompanies } from "./discovery-match.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { inPlace, normalizePlace } from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import { asksRegistry, type MapsFirstDeps } from "./platform-maps-discovery.js";
import { underCeiling } from "./provider-hold.js";

const MAX_ROLES = 3;
const MAX_POSTINGS_PER_RUN = 120;
/** Postings asked per role from one source: more only makes the run outlast the search's time. */
const MAX_POSTINGS_PER_ROLE = 25;
/** How long a jobs search may scrape when the caller gave no deadline (a background round). */
const DEFAULT_SCRAPE_WINDOW_MS = 150_000;
/** Time kept after scraping for the registry match and the answer. */
const MATCH_RESERVE_MS = 40_000;
/** How long matching may take when the caller gave no deadline. */
const DEFAULT_MATCH_WINDOW_MS = 90_000;
/** Site footer reads stop this long before the search must answer. */
const FOOTER_CUTOFF_MS = 15_000;
/** No new place starts matching this close to the answer. */
const PLACE_CUTOFF_MS = 6_000;
/** Bumped when the scrape inputs change, so a cached scrape from the old inputs is not served again. */
const SCRAPE_CACHE_VERSION = 2;
const MAX_CHARGE_PER_JOBS_RUN_USD = 0.5;
/** Gupy runs per search (one per role). */
const MAX_GUPY_RUNS = 2;
/** A Gupy run reads one term and costs cents; its cap is lower than LinkedIn's. */
const MAX_CHARGE_PER_GUPY_RUN_USD = 0.1;

const ATS_OR_STAFFING_NAME =
  /^(abler(\s+vagas)?|gupy|vagas\.com(\.br)?|infojobs|catho|randstad|adecco|manpower|michael\s+page|robert\s+half|page\s+personnel|robertwalters|hays|sagarh)$/i;

const foldText = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Ensures fuzzy job searches did not return an unrelated job title that lacks the asked role keywords. */
function titleMatchesRoles(title: string | undefined, roles: string[]): boolean {
  if (!title) return false;
  const foldedTitle = foldText(title);
  const titleWords = new Set(foldedTitle.split(/[^a-z0-9]+/).filter(Boolean));
  const stop = new Set(["de", "da", "do", "dos", "das", "em", "para", "e", "jr", "pl", "sr"]);
  return roles.some((role) => {
    const tokens = foldText(role)
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 2 && !stop.has(token));
    if (tokens.length === 0) return true;
    return tokens.some((token) =>
      token.length >= 3 ? foldedTitle.includes(token) : titleWords.has(token),
    );
  });
}

/** Where the actors look: the state (and its first city) the person asked for, else all of Brazil. */
export function actorPlace(criteria: Pick<DiscoveryCriteria, "state" | "cities">): {
  location: string;
  states: string[];
  stateName: string;
} {
  const code = criteria.state?.trim().toUpperCase();
  const state = code ? BRAZIL_STATES.find((s) => s.code === code) : undefined;
  const city = criteria.cities?.find((c) => c.trim())?.trim();
  if (!state) return { location: "Brazil", states: [], stateName: "" };
  return {
    location: city ? `${city}, ${state.name}, Brazil` : `${state.name}, Brazil`,
    states: [state.code],
    stateName: state.name,
  };
}

type JobsPrisma = MapsFirstDeps["prisma"] &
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
 * Companies hiring for specific roles, orchestrated through DB-configured actors (`curious_coder~linkedin-jobs-scraper`
 * pinned to `geoId=106057199&location=Brazil` -> LinkedIn reserves -> Gupy reserves), 24h scrape cache, and layered
 * Federal Revenue matching.
 */
export class PlatformJobsDiscovery implements DiscoveryProvider {
  private readonly registry: DiscoveryActorRegistry;

  constructor(
    private readonly deps: {
      prisma: JobsPrisma;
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
    const searchEndsAt =
      Date.now() + (scope?.deadlineMs ?? DEFAULT_SCRAPE_WINDOW_MS + DEFAULT_MATCH_WINDOW_MS);
    const roles = (criteria.jobRoles ?? []).slice(0, MAX_ROLES);
    if (roles.length === 0) {
      onStats?.({ returned: 0, named: 0, inPlace: 0 });
      return [];
    }
    const token = await this.deps.token();
    if (!token) throw new Error("Discovery jobs is not set up");

    const segCnaes = !criteria.cnaes?.length ? [...segmentCnaes(criteria.segment)] : [];
    const effectiveCriteria: DiscoveryCriteria =
      segCnaes.length > 0 ? { ...criteria, cnaes: segCnaes } : criteria;
    const isNarrowed = Boolean(
      asksRegistry(effectiveCriteria) || criteria.state || (criteria.cities?.length ?? 0) > 0,
    );
    const share = Math.min(
      MAX_POSTINGS_PER_ROLE,
      MAX_POSTINGS_PER_RUN,
      Math.max(10, Math.ceil((limit * (isNarrowed ? 12 : 4)) / roles.length)),
    );
    const signal = criteria.signal ?? "abertura-de-vagas";
    const urls = linkedinJobsSearchUrls(roles, criteria.state);
    const queryHash = createHash("sha256")
      .update(
        JSON.stringify({ v: SCRAPE_CACHE_VERSION, signal, roles, state: criteria.state, share }),
      )
      .digest("hex")
      .slice(0, 32);

    await scope?.onProgress?.({ stage: "scrape", place: roles.join(", ") });

    let scrapedItems: ScrapedCompanyItem[] = [];
    let returnedCount = 0;
    let activeActorId = this.deps.actorId ?? "curious_coder~linkedin-jobs-scraper";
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
      const windowMs = Math.max(
        20_000,
        (scope?.deadlineMs ?? DEFAULT_SCRAPE_WINDOW_MS) - MATCH_RESERVE_MS,
      );
      const deadlineAt = Date.now() + windowMs;
      const place = actorPlace(criteria);
      const families: Array<string | undefined> = this.deps.actorId
        ? [undefined]
        : [...new Set((await this.registry.actorsFor(signal)).map(actorFamily))];
      const runRes = await underCeiling(
        scope?.ceiling?.hold,
        scope?.ceiling?.organizationId,
        "apify",
        Math.round(
          roles.length *
            (MAX_CHARGE_PER_JOBS_RUN_USD +
              (families.includes("gupy") ? MAX_CHARGE_PER_GUPY_RUN_USD : 0)) *
            1_000_000,
        ),
        async (spend) => {
          // Every source at once, adding up: one that is slow or empty no longer leaves the search with nothing.
          // LinkedIn reads every role in one run; Gupy reads one term per run, so it runs for the first two roles only,
          // which keeps the search within the few concurrent runs a small Apify plan allows.
          const runs = families.flatMap((family) =>
            family === "gupy"
              ? roles.slice(0, MAX_GUPY_RUNS).map((role) => ({ family, queries: [role] }))
              : [{ family, queries: roles }],
          );
          const settled = await Promise.allSettled(
            runs.map((run) =>
              this.registry.runSignal({
                signal,
                token,
                variables: {
                  urls: run.family === "gupy" ? [] : urls,
                  queries: run.queries,
                  limit: share,
                  country: criteria.country,
                  ...place,
                },
                maxChargeUsd:
                  run.family === "gupy" ? MAX_CHARGE_PER_GUPY_RUN_USD : MAX_CHARGE_PER_JOBS_RUN_USD,
                deadlineAt,
                ...(run.family ? { family: run.family } : {}),
                ...(this.deps.actorId ? { overrideActorId: this.deps.actorId } : {}),
                ...(this.deps.fetcher ? { fetcher: this.deps.fetcher } : {}),
              }),
            ),
          );
          const done = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
          const failures = settled.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
          if (done.length === 0 && failures.length > 0) throw failures[0];
          const costMicros = done.reduce((sum, r) => sum + r.costMicros, 0);
          spend(costMicros);
          const actorIds = [
            ...new Set(done.filter((r) => r.rows.length > 0).map((r) => r.actorId)),
          ];
          const perActor = done.map((r) => `${r.actorId}:${r.rows.length}/${r.items.length}`);
          getLogger().info("discovery jobs scrape", {
            signal,
            roles: roles.length,
            share,
            runs: perActor,
            failed: failures.length,
          });
          return {
            actorId: actorIds.join("+") || done[0]?.actorId || "",
            build: done[0]?.build ?? null,
            rows: done.flatMap((r) => r.rows),
            items: done.flatMap((r) =>
              r.items.length > 0
                ? r.items
                : mapLinkedinJobRows(r.rows, signal).length > 0
                  ? mapLinkedinJobRows(r.rows, signal)
                  : mapGupyJobRows(r.rows, signal),
            ),
            costMicros,
          };
        },
      );
      if (runRes.costMicros > 0) {
        scope?.onProviderCost?.("apify", runRes.costMicros);
      }
      returnedCount = runRes.rows.length;
      activeActorId = runRes.actorId || activeActorId;
      scrapedItems = runRes.items;
      const relevant = scrapedItems.filter((item) =>
        titleMatchesRoles(item.evidence.phrase, roles),
      );
      // Only a scrape that found postings for the roles asked is kept: an empty or off-topic one is tried afresh.
      if (this.deps.prisma.discoveryScrapeRun && relevant.length > 0) {
        await saveScrapeRunCache(
          { discoveryScrapeRun: this.deps.prisma.discoveryScrapeRun },
          {
            signal,
            actorId: activeActorId,
            queryHash,
            queryText: roles.join(" | "),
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

    const asksHrSector = (effectiveCriteria.cnaes ?? []).some((c) => c.startsWith("78"));
    const named = scrapedItems.filter((item) => {
      if (!asksHrSector && ATS_OR_STAFFING_NAME.test(item.name.trim())) return false;
      return titleMatchesRoles(item.evidence.phrase, roles);
    });

    const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
    const minPostings = recipe?.source === "jobs" ? (recipe.minPostings ?? 1) : 1;
    const postings = new Map<string, number>();
    for (const item of named) {
      const key = item.name.toLowerCase();
      postings.set(key, (postings.get(key) ?? 0) + 1);
    }

    const left: Partial<Record<LeftReason, number>> = {};
    const leave = (reason: LeftReason) => {
      left[reason] = (left[reason] ?? 0) + 1;
    };
    const seen = new Set<string>();
    const hiring = named.filter((item) => {
      const key = item.name.toLowerCase();
      if (seen.has(key) || (postings.get(key) ?? 0) < minPostings) return false;
      seen.add(key);
      const place = normalizePlace(item.city, item.state, "BR");
      if (
        place.city &&
        place.state &&
        !inPlace(
          { name: item.name, city: item.city, state: item.state, country: "BR" },
          effectiveCriteria,
        )
      ) {
        leave("place");
        return false;
      }
      return true;
    });

    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    const byPlace = new Map<
      string,
      { city: { name?: string; state?: string }; items: ScrapedCompanyItem[] }
    >();
    for (const item of hiring) {
      const place = normalizePlace(item.city, item.state, "BR");
      const cityKey =
        place.city && !/remoto|remote|hibrido|home office/i.test(place.city)
          ? place.city
          : undefined;
      const stateKey = place.state ?? effectiveCriteria.state;
      const key = `${cityKey ?? ""}|${stateKey ?? ""}`;
      const group = byPlace.get(key) ?? {
        city: { ...(cityKey ? { name: cityKey } : {}), ...(stateKey ? { state: stateKey } : {}) },
        items: [],
      };
      group.items.push(item);
      byPlace.set(key, group);
    }

    const verifiedFound: FoundCompany[] = [];
    const unconfirmedFound: FoundCompany[] = [];
    let totalHigh = 0;
    let totalMedium = 0;
    let totalLow = 0;
    let cacheHits = fromScrapeCache ? hiring.length : 0;

    // The places with the most postings match first, so a search out of time still answers with the biggest.
    const places = [...byPlace.values()].sort((a, b) => b.items.length - a.items.length);
    for (const { city, items: placeItems } of places) {
      if (Date.now() > searchEndsAt - PLACE_CUTOFF_MS) break;
      await scope?.onProgress?.({
        stage: "match",
        place: city.name ?? city.state ?? "Brasil",
      });
      const matchRes = await matchDiscoveryCompanies({
        prisma: this.deps.prisma,
        criteria: effectiveCriteria,
        items: placeItems,
        place: city,
        spaceId: scope?.spaceId,
        roundId: scope?.roundId,
        actorId: activeActorId,
        rdapEnabled: this.deps.rdapEnabled ?? false,
        includeUnconfirmedMedium: true,
        deadlineAt: searchEndsAt - FOOTER_CUTOFF_MS,
        ...(this.deps.fetchHtml ? { fetchHtml: this.deps.fetchHtml } : {}),
        knownRoots: known,
        onStats: (mStats) => {
          for (const [k, v] of Object.entries(mStats.left) as [LeftReason, number][]) {
            left[k] = (left[k] ?? 0) + v;
          }
          totalHigh += mStats.high;
          totalMedium += mStats.medium;
          totalLow += mStats.low;
          if (!fromScrapeCache) cacheHits += mStats.fromCache;
        },
      });
      for (const company of matchRes.verified) {
        if (!asksHrSector && company.profile?.cnae?.code?.startsWith("78")) {
          leave("activity");
          continue;
        }
        verifiedFound.push(company);
      }
      for (const company of matchRes.unconfirmed) {
        if (!asksHrSector && company.profile?.cnae?.code?.startsWith("78")) {
          leave("activity");
          continue;
        }
        unconfirmedFound.push(company);
      }
    }

    await scope?.onProgress?.({ stage: "validate", place: "Receita Federal" });
    const results = [...verifiedFound, ...unconfirmedFound].filter((c) => Boolean(c.cnpj));
    getLogger().info("discovery jobs funnel", {
      signal,
      actor: activeActorId,
      fromCache: fromScrapeCache,
      scraped: returnedCount,
      normalized: scrapedItems.length,
      titleMatched: named.length,
      hiring: hiring.length,
      matchedHigh: totalHigh,
      matchedMedium: totalMedium,
      shown: Math.min(results.length, limit * 2),
      left,
    });
    onStats?.({
      returned: returnedCount,
      named: named.length,
      inPlace: results.length,
      left,
      matchedHigh: totalHigh,
      matchedMedium: totalMedium,
      matchedLow: totalLow,
      fromCache: cacheHits,
    });
    return results.slice(0, limit * 2);
  }
}

void gupyDiscoveryInput;
void companyOfGupyJob;
