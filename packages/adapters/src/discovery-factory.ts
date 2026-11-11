import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { RegistryBaseDiscovery } from "./cnpj-base.js";
import { BrasilApiRegistry, FallbackRegistry, ReceitaWsRegistry } from "./company-registry.js";
import {
  type ApifyDiscoveryConnections,
  createComposioApifyDiscovery,
  createComposioApifyJobsDiscovery,
  routeDiscovery,
} from "./composio-apify-discovery.js";
import { type CascadeDeps, WebSearchCnpjFinder } from "./discovery-cascade.js";
import { type DiscoveryProvider, RoutedDiscovery } from "./discovery-provider.js";
import { type EnrichmentCredits, platformCreditsOf } from "./enrichment-credits.js";
import { EnrichmentSettings } from "./enrichment-settings.js";
import { defaultPostalCodes } from "./geocoder.js";
import { BndesDiscovery, PncpTenderDiscovery } from "./public-signal-discovery.js";

export type DiscoveryDependencies = {
  provider: DiscoveryProvider;
  cascade: CascadeDeps;
  credits: EnrichmentCredits;
};

export type CreateDiscoveryDependenciesOptions = {
  prisma: PrismaClient;
  secrets?: SecretStore | undefined;
  integrationSettings?:
    | {
        resolve(connectorId: string): Promise<any>;
      }
    | undefined;
  apifyConnections?: ApifyDiscoveryConnections | undefined;
};

export function defaultApifyDiscoveryConnections(prisma: PrismaClient): ApifyDiscoveryConnections {
  return {
    async forSpace(spaceId: string) {
      const row = await prisma.connection.findFirst({
        where: { spaceId, connectorId: "composio", provider: "apify", status: "connected" },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          userId: true,
          provider: true,
          displayName: true,
          providerRef: true,
        },
      });
      return row ? { userId: row.userId, connection: row } : null;
    },
  };
}

export function createDiscoveryDependencies(
  options: CreateDiscoveryDependenciesOptions,
): DiscoveryDependencies {
  const { prisma, secrets, integrationSettings } = options;
  const apifyConnections = options.apifyConnections ?? defaultApifyDiscoveryConnections(prisma);

  const enrichmentCredentials = () =>
    secrets ? new EnrichmentSettings(prisma, secrets).resolve() : Promise.resolve(undefined);

  const composioResolve = () =>
    integrationSettings ? integrationSettings.resolve("composio") : Promise.resolve(undefined);

  const provider = routeDiscovery({
    dataService: new RoutedDiscovery({
      credentials: enrichmentCredentials,
    }),
    apify: createComposioApifyDiscovery({
      resolve: composioResolve,
      connections: apifyConnections,
    }),
    apifyJobs: createComposioApifyJobsDiscovery({
      resolve: composioResolve,
      connections: apifyConnections,
    }),
    registryBase: new RegistryBaseDiscovery({ prisma }),
    tenders: new PncpTenderDiscovery(),
    bndes: new BndesDiscovery(),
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
