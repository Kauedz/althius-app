import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import { ApifySettings } from "./apify-settings.js";
import { RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import { routeDiscovery } from "./composio-apify-discovery.js";
import type { CascadeDeps } from "./discovery-cascade.js";
import { WebSearchCnpjFinder } from "./discovery-cascade.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import { RoutedDiscovery } from "./discovery-provider.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { platformCreditsOf } from "./enrichment-credits.js";
import { EnrichmentSettings } from "./enrichment-settings.js";
import { createFirecrawlExtractor } from "./firecrawl-client.js";
import { defaultPostalCodes } from "./geocoder.js";
import { PlatformAdsDiscovery } from "./platform-ads-discovery.js";
import { PlatformJobsDiscovery } from "./platform-jobs-discovery.js";
import {
  describedOnly,
  MapsFirstDiscovery,
  needsMap,
  platformMapSource,
} from "./platform-maps-discovery.js";
import { BndesDiscovery, PncpTenderDiscovery } from "./public-signal-discovery.js";
import {
  createDiscoveryWebSearch,
  createWebSearchCache,
  webCompanySource,
} from "./web-search-discovery.js";

export type DiscoveryDependencies = {
  provider: DiscoveryProvider;
  cascade: CascadeDeps;
  credits: EnrichmentCredits;
};

export function withOpenSourceFallback(
  primary: DiscoveryProvider,
  openSource: DiscoveryProvider,
): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      try {
        return await primary.search(criteria, limit, onCost, onStats, scope);
      } catch (error) {
        if (criteria.signal) {
          getLogger().warn("discovery signal source failed; refusing unverified fallback", {
            name: error instanceof Error ? error.name : "unknown",
            signal: criteria.signal,
          });
          throw error;
        }
        getLogger().warn("discovery paid source failed; using open-source fallback", {
          name: error instanceof Error ? error.name : "unknown",
        });
        return openSource.search(criteria, limit, onCost, onStats, scope);
      }
    },
  };
}

export type CreateDiscoveryDependenciesOptions = {
  prisma: PrismaClient;
  secrets?: SecretStore | undefined;
};

/**
 * Wraps internet-first discovery (SearXNG + Firecrawl -> Receita -> Apify Map fallback) so that
 * when the web/map stage fails or returns fewer companies than requested and local Receita covers
 * the criteria (with no map-only rating/review threshold), the remaining companies are completed
 * transparently from the local Federal Revenue database.
 */
export function withRegistryFallback(deps: {
  routed: DiscoveryProvider;
  mapsFirst: DiscoveryProvider;
  registryBase: Pick<RegistryBaseDiscovery, "covers" | "search">;
}): DiscoveryProvider {
  const { routed, mapsFirst, registryBase } = deps;
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      const internetFirst =
        (needsMap(criteria) || Boolean(criteria.hasPhone) || describedOnly(criteria)) &&
        !criteria.signal;
      if (!internetFirst) {
        return routed.search(criteria, limit, onCost, onStats, scope);
      }
      const needsMapOnlyMetric =
        criteria.minRating !== undefined || criteria.minReviews !== undefined;
      let internetStats: SearchStats | undefined;
      let fromInternet: FoundCompany[] = [];
      try {
        fromInternet = await mapsFirst.search(
          criteria,
          limit,
          onCost,
          (stats) => {
            internetStats = stats;
          },
          scope,
        );
      } catch (error) {
        if (needsMapOnlyMetric || !(await registryBase.covers(criteria))) {
          throw error;
        }
        getLogger().warn("discovery internet stage failed, falling back to local Receita base", {
          name: error instanceof Error ? error.name : "unknown",
        });
      }
      const target = scope?.target ?? limit;
      if (
        fromInternet.length >= target ||
        needsMapOnlyMetric ||
        !(await registryBase.covers(criteria))
      ) {
        if (internetStats) onStats?.(internetStats);
        return fromInternet;
      }
      const remaining = Math.max(1, target - fromInternet.length);
      const seenRoots = new Set(
        fromInternet.map((company) => company.cnpj?.slice(0, 8)).filter(Boolean),
      );
      let registryStats: SearchStats | undefined;
      const rawExtra = await registryBase.search(
        criteria,
        criteria.hasWebsite ? remaining * 4 : remaining * 2,
        onCost,
        (stats) => {
          registryStats = stats;
        },
        scope,
      );
      const extra = rawExtra
        .filter((company) => {
          const root = company.cnpj?.slice(0, 8);
          if (root && seenRoots.has(root)) return false;
          if (criteria.hasWebsite && !company.domain) return false;
          if (root) seenRoots.add(root);
          return true;
        })
        .slice(0, remaining);
      if (extra.length > 0 && scope?.onFound) {
        await scope.onFound(extra);
      }
      if (fromInternet.length === 0 && registryStats) {
        onStats?.(registryStats);
      } else if (internetStats) {
        onStats?.({
          ...internetStats,
          returned: internetStats.returned + extra.length,
          named: internetStats.named + extra.length,
          inPlace: internetStats.inPlace + extra.length,
        });
      } else if (registryStats) {
        onStats?.(registryStats);
      }
      return [...fromInternet, ...extra];
    },
  };
}

export function createDiscoveryDependencies(
  options: CreateDiscoveryDependenciesOptions,
): DiscoveryDependencies {
  const { prisma, secrets } = options;

  const enrichmentCredentials = () =>
    secrets ? new EnrichmentSettings(prisma, secrets).resolve() : Promise.resolve(undefined);

  // Discovery uses web-first (SearXNG + Firecrawl self-hosted -> local Receita DB), public open
  // sources (PNCP/BNDES), and Apify map only as fallback when web-first does not meet the target.
  const platformKey = () =>
    secrets ? new ApifySettings(prisma, secrets).resolve() : Promise.resolve(undefined);
  // Stage 1 Internet: SearXNG discovers candidate URLs, Firecrawl self-hosted extracts clean page
  // facts (CNPJ, phone, Google rating, signals) with lightweight SSRF-safe HTTP fallback, then
  // Stage 2 confirms and enriches every company against the local Federal Revenue database.
  const webSearch = createDiscoveryWebSearch();
  const pageExtractor = createFirecrawlExtractor();
  const mapsFirst = new MapsFirstDiscovery({
    prisma,
    map: platformMapSource({ token: platformKey }),
    web: webSearch
      ? webCompanySource({
          search: webSearch.primary,
          fallback: webSearch.fallback,
          extractor: pageExtractor,
          maxPerRun: webSearch.maxPerRun,
          cache: createWebSearchCache({ prisma }),
        })
      : undefined,
  });
  const registryBase = new RegistryBaseDiscovery({ prisma });
  // Searches without an external signal can use the registry/web fallback if a paid source fails. Signal searches
  // must not be broadened: their selected source is the only one that can confirm the requested evidence.
  const openSource: DiscoveryProvider = {
    async search(criteria, limit, onCost, onStats, scope) {
      if (await registryBase.covers(criteria)) {
        return registryBase.search(criteria, limit, onCost, onStats, scope);
      }
      return mapsFirst.search(criteria, limit, onCost, onStats, scope);
    },
  };
  const routed = routeDiscovery({
    dataService: new RoutedDiscovery({
      credentials: enrichmentCredentials,
    }),
    apify: mapsFirst,
    apifyJobs: withOpenSourceFallback(
      new PlatformJobsDiscovery({ prisma, token: platformKey }),
      openSource,
    ),
    registryBase,
    tenders: new PncpTenderDiscovery({ prisma }),
    bndes: new BndesDiscovery({ prisma }),
    ads: withOpenSourceFallback(
      new PlatformAdsDiscovery({ prisma, token: platformKey }),
      openSource,
    ),
  });
  const provider = withRegistryFallback({
    routed,
    mapsFirst,
    registryBase,
  });

  const cascade: CascadeDeps = {
    cnpj: new WebSearchCnpjFinder({
      credentials: enrichmentCredentials,
    }),
    registry: new FallbackRegistry(new BrasilApiRegistry(), new ReceitaWsRegistry()),
    postalCodes: defaultPostalCodes(),
  };

  const credits = platformCreditsOf(prisma);

  return { provider, cascade, credits };
}
