import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { ApifySettings } from "./apify-settings.js";
import { RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import { routeDiscovery } from "./composio-apify-discovery.js";
import { type CascadeDeps, WebSearchCnpjFinder } from "./discovery-cascade.js";
import { type DiscoveryProvider, RoutedDiscovery } from "./discovery-provider.js";
import { type EnrichmentCredits, platformCreditsOf } from "./enrichment-credits.js";
import { EnrichmentSettings } from "./enrichment-settings.js";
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

  // Discovery uses only the Federal Revenue base, public open sources (PNCP/BNDES), Apify, and Treg fallback.
  const platformKey = () =>
    secrets ? new ApifySettings(prisma, secrets).resolve() : Promise.resolve(undefined);
  // Discovery web search (SearXNG first, Tavily as reserve when configured) is looked at before the paid map.
  const webSearch = createDiscoveryWebSearch();
  const mapsFirst = new MapsFirstDiscovery({
    prisma,
    map: platformMapSource({ token: platformKey }),
    web: webSearch
      ? webCompanySource({
          search: webSearch.primary,
          fallback: webSearch.fallback,
          maxPerRun: webSearch.maxPerRun,
          cache: createWebSearchCache({ prisma }),
        })
      : undefined,
  });
  const registryBase = new RegistryBaseDiscovery({ prisma });
  const routed = routeDiscovery({
    dataService: new RoutedDiscovery({
      credentials: enrichmentCredentials,
    }),
    apify: mapsFirst,
    apifyJobs: new PlatformJobsDiscovery({ prisma, token: platformKey }),
    registryBase,
    tenders: new PncpTenderDiscovery({ prisma }),
    bndes: new BndesDiscovery({ prisma }),
    ads: new PlatformAdsDiscovery({ prisma, token: platformKey }),
  });
  const provider: DiscoveryProvider = {
    // A site or a rating is only on the map, so the map goes first and the registry confirms. A search told only in
    // words is the map's too, on the platform's key. The rest routes via Receita local, Apify, or public signals.
    search: (criteria, limit, onCost, onStats, scope) =>
      (needsMap(criteria) || describedOnly(criteria)) && !criteria.signal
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
