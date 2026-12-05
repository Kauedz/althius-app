import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { loadReceitaPoolCache, saveReceitaPoolCache } from "@althius/db";
import { getLogger } from "@althius/logging";
import {
  createTokenApifyMacro,
  searchWithSourceChain,
  withApifyMacroFallback,
} from "./apify-macro-collector.js";
import { ApifySettings } from "./apify-settings.js";
import { lookupReceitaByDistinctiveToken, RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import { routeDiscovery } from "./composio-apify-discovery.js";
import type { CascadeDeps } from "./discovery-cascade.js";
import { WebSearchCnpjFinder } from "./discovery-cascade.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import { RoutedDiscovery } from "./discovery-provider.js";
import { lookupByEmailDomain } from "./domain-owner.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { platformCreditsOf } from "./enrichment-credits.js";
import { EnrichmentSettings } from "./enrichment-settings.js";
import { createFirecrawlExtractor } from "./firecrawl-client.js";
import { defaultPostalCodes } from "./geocoder.js";
import { findCnpjLocally } from "./local-cnpj-finder.js";
import { createMapsRatingVerifier, placesApiKeyFromEnv } from "./maps-rating-verifier.js";
import { MetaAdLibraryDiscovery } from "./meta-ad-library.js";
import { describedOnly, MapsFirstDiscovery, needsMap } from "./platform-maps-discovery.js";
import { BndesDiscovery, PncpTenderDiscovery } from "./public-signal-discovery.js";
import {
  createPrismaSegmentAdsCache,
  createPrismaSegmentIndex,
  createRegistryFirstAdsDiscovery,
} from "./registry-first-ads.js";
import type { SignalRegistryLookup } from "./searxng-firecrawl-discovery.js";
import { SearxngFirecrawlDiscovery } from "./searxng-firecrawl-discovery.js";
import { SEARXNG_DEFAULT_URL, SearxngWebSearchProvider } from "./searxng-web-search.js";
import {
  createDiscoveryWebSearch,
  createWebSearchCache,
  webCompanySource,
} from "./web-search-discovery.js";

export type DiscoveryDependencies = {
  provider: DiscoveryProvider;
  cascade: CascadeDeps;
  credits: EnrichmentCredits;
  mapsRating: ReturnType<typeof createMapsRatingVerifier>;
};

function signalRegistryLookup(prisma: PrismaClient): SignalRegistryLookup {
  return {
    byDomain: async (domain) => {
      const { rows } = await lookupByEmailDomain(prisma, domain);
      return rows.map((row) => ({
        cnpj: row.cnpj,
        legalName: row.legalName,
        city: row.cityName,
        state: row.state,
        domain: row.emailDomain ?? domain,
        headOffice: row.headOffice,
      }));
    },
    byNamePlace: async (input) => {
      const found = await findCnpjLocally(prisma, input);
      if (!found) return null;
      return {
        cnpj: found.cnpj,
        legalName: found.legalName,
        city: found.city,
        state: input.state,
      };
    },
  };
}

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
 * Wraps internet-first discovery (SearXNG + Firecrawl -> Receita) so that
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

/**
 * Routes keyword-level ad searches by signal.
 * Meta Ad Library never falls back to Apify; Google Ads and LinkedIn Ads retain their Apify fallback.
 */
export function createAdsKeywordPath(deps: {
  ads: DiscoveryProvider;
  apifyAdsMacro: DiscoveryProvider;
}): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      if (criteria.signal === "anuncios-google") {
        return searchWithSourceChain(
          [
            { name: "fallback", provider: deps.ads },
            { name: "apify", provider: deps.apifyAdsMacro },
          ],
          criteria,
          limit,
          onCost,
          onStats,
          scope,
          "ads_source_missing",
        );
      }
      if (criteria.signal === "anuncios-linkedin") {
        return withApifyMacroFallback({
          apify: deps.apifyAdsMacro,
          fallback: deps.ads,
          missingCode: "ads_source_missing",
        }).search(criteria, limit, onCost, onStats, scope);
      }
      return deps.ads.search(criteria, limit, onCost, onStats, scope);
    },
  };
}

export function createDiscoveryDependencies(
  options: CreateDiscoveryDependenciesOptions,
): DiscoveryDependencies {
  const { prisma, secrets } = options;

  const enrichmentCredentials = () =>
    secrets ? new EnrichmentSettings(prisma, secrets).resolve() : Promise.resolve(undefined);

  // Official sources (Receita, Google Ads RPC, PNCP, BNDES) stay primary for their signals.
  // Meta Ad Library never uses Apify: it uses the official Meta Ad Library token (when configured)
  // and SearXNG/Firecrawl fallback only. Apify remains available for Google/LinkedIn/Jobs/Maps.
  const webSearch =
    createDiscoveryWebSearch() ??
    (process.env.WEB_SEARCH_PROVIDER?.trim().toLowerCase() === "off" ||
    process.env.WEB_SEARCH_PROVIDER?.trim().toLowerCase() === "disabled"
      ? undefined
      : {
          primary: new SearxngWebSearchProvider({
            baseUrl: process.env.SEARXNG_URL?.trim() || SEARXNG_DEFAULT_URL,
          }),
          maxPerRun: 20,
        });
  const pageExtractor = createFirecrawlExtractor({
    ...process.env,
    FIRECRAWL_BASE_URL: process.env.FIRECRAWL_BASE_URL?.trim() || "http://firecrawl:3002",
  });
  const mapsFirst = new MapsFirstDiscovery({
    prisma,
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
  const registryLookup = signalRegistryLookup(prisma);
  const jobs =
    webSearch &&
    new SearxngFirecrawlDiscovery({
      search: webSearch.primary,
      extractor: pageExtractor,
      kind: "jobs",
      registry: registryLookup,
      listingFetch: "default",
    });
  const ads =
    webSearch &&
    new MetaAdLibraryDiscovery({
      search: webSearch.primary,
      extractor: pageExtractor,
      registry: registryLookup,
    });
  const registryBase = new RegistryBaseDiscovery({ prisma });
  const resolveApifyToken = async () =>
    secrets ? new ApifySettings(prisma, secrets).resolve() : undefined;
  const apifyJobsMacro = createTokenApifyMacro({
    token: resolveApifyToken,
    kind: "jobs",
    registry: registryLookup,
  });
  const apifyAdsMacro = createTokenApifyMacro({
    token: resolveApifyToken,
    kind: "ads",
    registry: registryLookup,
  });
  const apifyMapsMacro = createTokenApifyMacro({ token: resolveApifyToken, kind: "maps" });
  const mapsWithMacro = withApifyMacroFallback({
    apify: apifyMapsMacro,
    fallback: mapsFirst,
    missingCode: "maps_source_missing",
  });
  const jobsWithMacro = jobs
    ? withApifyMacroFallback({
        apify: apifyJobsMacro,
        fallback: jobs,
        missingCode: "jobs_source_missing",
      })
    : undefined;
  const adsKeywordPath = ads ? createAdsKeywordPath({ ads, apifyAdsMacro }) : undefined;
  const adsWithMacro = adsKeywordPath
    ? createRegistryFirstAdsDiscovery({
        registryBase,
        keywordAds: adsKeywordPath,
        cache: createPrismaSegmentAdsCache(prisma),
        index: createPrismaSegmentIndex(prisma),
        poolCache: {
          load: (key) => loadReceitaPoolCache(prisma, key),
          save: (key, items, meta) => saveReceitaPoolCache(prisma, { key, items, ...meta }),
        },
        lookupByName: (input) => lookupReceitaByDistinctiveToken(prisma, input),
      })
    : undefined;
  const routed = routeDiscovery({
    dataService: new RoutedDiscovery({
      credentials: enrichmentCredentials,
    }),
    apify: mapsWithMacro,
    ...(jobsWithMacro ? { apifyJobs: jobsWithMacro } : {}),
    registryBase,
    tenders: new PncpTenderDiscovery({ prisma }),
    bndes: new BndesDiscovery({ prisma }),
    ...(adsWithMacro ? { ads: adsWithMacro } : {}),
  });
  const provider = withRegistryFallback({
    routed,
    mapsFirst: mapsWithMacro,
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
  const mapsRating = createMapsRatingVerifier({
    search: webSearch?.primary,
    extractor: pageExtractor,
    placesKey: placesApiKeyFromEnv(),
  });

  return { provider, cascade, credits, mapsRating };
}
