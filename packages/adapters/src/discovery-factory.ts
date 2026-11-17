import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { ApifySettings } from "./apify-settings.js";
import { platformProviderBudget } from "./chained-enrichment.js";
import { RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import { routeDiscovery } from "./composio-apify-discovery.js";
import { type CascadeDeps, WebSearchCnpjFinder } from "./discovery-cascade.js";
import { type DiscoveryProvider, RoutedDiscovery } from "./discovery-provider.js";
import { type EnrichmentCredits, platformCreditsOf } from "./enrichment-credits.js";
import { EnrichmentSettings } from "./enrichment-settings.js";
import { defaultPostalCodes } from "./geocoder.js";
import { kipflowSettings } from "./kipflow-client.js";
import {
  KIPFLOW_ECOMMERCE_SEARCH,
  KIPFLOW_FLEET_SEARCH,
  KipflowDiscovery,
  withKipflowFirst,
} from "./kipflow-discovery.js";
import { PlatformAdsDiscovery } from "./platform-ads-discovery.js";
import { PlatformJobsDiscovery } from "./platform-jobs-discovery.js";
import {
  describedOnly,
  MapsFirstDiscovery,
  needsMap,
  platformMapSource,
} from "./platform-maps-discovery.js";
import { BndesDiscovery, PncpTenderDiscovery } from "./public-signal-discovery.js";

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

  // Discovery uses only the platform's own intelligence, paid by credits: never the workspace's connected apps.
  const platformKey = () =>
    secrets ? new ApifySettings(prisma, secrets).resolve() : Promise.resolve(undefined);
  const mapsFirst = new MapsFirstDiscovery({
    prisma,
    map: platformMapSource({ token: platformKey }),
  });
  const kipflowOptions = {
    prisma,
    token: () =>
      secrets ? kipflowSettings(prisma, secrets).resolve() : Promise.resolve(undefined),
    budget: platformProviderBudget(prisma),
    organizationOf: (spaceId: string) => platformCreditsOf(prisma).organizationOf(spaceId),
  };
  const kipflow = new KipflowDiscovery(kipflowOptions);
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
    // The signals the company data lists by itself, each company dear: only the companies delivered are charged.
    fleet: new KipflowDiscovery({ ...kipflowOptions, variant: KIPFLOW_FLEET_SEARCH }),
    ecommerce: new KipflowDiscovery({ ...kipflowOptions, variant: KIPFLOW_ECOMMERCE_SEARCH }),
  });
  const provider: DiscoveryProvider = withKipflowFirst(
    {
      // A site or a rating is only on the map, so the map goes first and the registry confirms. A search told only in
      // words is the map's too, on the platform's key. The rest of the routing (the registry base, a signal's own
      // source) is unchanged.
      search: (criteria, limit, onCost, onStats, scope) =>
        (needsMap(criteria) || describedOnly(criteria)) && !criteria.signal
          ? mapsFirst.search(criteria, limit, onCost, onStats, scope)
          : routed.search(criteria, limit, onCost, onStats, scope),
    },
    kipflow,
    registryBase,
  );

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
