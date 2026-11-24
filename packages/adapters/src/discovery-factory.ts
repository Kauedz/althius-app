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
