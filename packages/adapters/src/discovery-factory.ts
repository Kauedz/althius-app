import type { SecretStore } from "@althius/adapter-kit";
import type { DiscoveryCriteria } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import { ApifySettings } from "./apify-settings.js";
import { RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import { routeDiscovery } from "./composio-apify-discovery.js";
import { type CascadeDeps, WebSearchCnpjFinder } from "./discovery-cascade.js";
import { type DiscoveryProvider, RoutedDiscovery } from "./discovery-provider.js";
import { type EnrichmentCredits, platformCreditsOf } from "./enrichment-credits.js";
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

export type CreateDiscoveryDependenciesOptions = {
  prisma: PrismaClient;
  secrets?: SecretStore | undefined;
};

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
  // Open-source answer for sources that need a paid Apify balance (Meta ads, job boards): when the paid source fails
  // (403 out_of_balance, not set up, timeout), the search is answered by the local Federal Revenue base (when the
  // criteria name CNAEs/segment) or by SearXNG + Firecrawl confirmed in Receita, instead of ending in an error.
  const openSource: DiscoveryProvider = {
    async search(criteria, limit, onCost, onStats, scope) {
      if (await registryBase.covers(criteria)) {
        return registryBase.search(criteria, limit, onCost, onStats, scope);
      }
      return mapsFirst.search(criteria, limit, onCost, onStats, scope);
    },
  };
  const withOpenSourceFallback = (primary: DiscoveryProvider): DiscoveryProvider => ({
    async search(criteria, limit, onCost, onStats, scope) {
      try {
        return await primary.search(criteria, limit, onCost, onStats, scope);
      } catch (error) {
        getLogger().warn("discovery paid source failed; using open-source fallback", {
          name: error instanceof Error ? error.name : "unknown",
          signal: criteria.signal ?? "",
        });
        const { signal: _signal, ...withoutSignal } = criteria;
        return openSource.search(withoutSignal as DiscoveryCriteria, limit, onCost, onStats, scope);
      }
    },
  });
  const routed = routeDiscovery({
    dataService: new RoutedDiscovery({
      credentials: enrichmentCredentials,
    }),
    apify: mapsFirst,
    apifyJobs: withOpenSourceFallback(new PlatformJobsDiscovery({ prisma, token: platformKey })),
    registryBase,
    tenders: new PncpTenderDiscovery({ prisma }),
    bndes: new BndesDiscovery({ prisma }),
    ads: withOpenSourceFallback(new PlatformAdsDiscovery({ prisma, token: platformKey })),
  });
  const provider: DiscoveryProvider = {
    // Internet-first (SearXNG + Firecrawl -> Receita local DB -> Apify Map fallback) runs when the
    // search asks for website/phone/rating or describes a niche in words; other criteria route via
    // local Receita DB, public signals (PNCP/BNDES), or jobs/ads sources.
    search: (criteria, limit, onCost, onStats, scope) =>
      (needsMap(criteria) || Boolean(criteria.hasPhone) || describedOnly(criteria)) &&
      !criteria.signal
        ? mapsFirst.search(criteria, limit, onCost, onStats, scope)
        : routed.search(criteria, limit, onCost, onStats, scope),
  };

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
