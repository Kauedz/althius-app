// Finds companies through the workspace's own Apify, connected in Composio like any other app. Apify bills the
// workspace's account, so this search costs no platform credits. Each city is its own run, so a search over several
// cities of a state asks once per city and shares the limit between them.

import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { DiscoveryCriteria } from "@althius/contracts";
import { segmentById } from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { APIFY_RUN_ACTOR_TOOL, APIFY_TIMEOUT_SECONDS } from "./composio-apify-collector.js";
import type { MailConnection } from "./composio-email-sender.js";
import {
  companyOf,
  type DiscoveryProvider,
  type FoundCompany,
  fitsProfile,
  inPlace,
  type SearchStats,
} from "./discovery-provider.js";

/** The Apify store actor that lists businesses from a map search, with their site, address and category. */
export const DEFAULT_APIFY_ACTOR_COMPANIES = "compass~crawler-google-places";

/** The key the runner reads to tell a missing connection from a failed search. */
export const APIFY_DISCOVERY_NOT_CONNECTED = "Apify is not connected";

/** The most places one city run may ask for: the limit is shared, but a run is never asked for more than this. */
const MAX_PER_RUN = 25;

export interface ApifyDiscoveryConnections {
  /** An active Apify connection of the workspace and whose Composio account it is, or null when there is none. */
  forSpace(spaceId: string): Promise<{ userId: string; connection: MailConnection } | null>;
}

/** What one run asks the actor for: the words, the place and how many. */
export function apifyCompaniesInput(
  criteria: DiscoveryCriteria,
  place: string | undefined,
  limit: number,
): Record<string, unknown> {
  const segment = segmentById(criteria.segment);
  const words = [criteria.query, segment?.terms.split(" ").slice(0, 2).join(" ")]
    .filter(Boolean)
    .join(" ")
    .trim();
  return {
    searchStringsArray: [words || criteria.industry || "empresa"],
    locationQuery: [place, criteria.state, "Brasil"].filter(Boolean).join(", "),
    countryCode: criteria.country.toLowerCase(),
    language: "pt-BR",
    maxCrawledPlacesPerSearch: Math.min(limit, MAX_PER_RUN),
    skipClosedPlaces: true,
  };
}

export function createComposioApifyDiscovery(deps: {
  /** The Composio provider, or undefined while it is not set up. */
  resolve: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  connections: ApifyDiscoveryConnections;
  actorId?: string;
}): DiscoveryProvider {
  const actorId = deps.actorId ?? DEFAULT_APIFY_ACTOR_COMPANIES;
  return {
    async search(
      criteria: DiscoveryCriteria,
      limit: number,
      _onCost?: (micros: number) => void,
      onStats?: (stats: SearchStats) => void,
      scope?: { spaceId: string },
    ): Promise<FoundCompany[]> {
      if (!scope) throw new Error(APIFY_DISCOVERY_NOT_CONNECTED);
      const found = await deps.connections.forSpace(scope.spaceId);
      const composio = await deps.resolve();
      if (!found || !composio) throw new Error(APIFY_DISCOVERY_NOT_CONNECTED);
      const { userId, connection } = found;
      const context: AdapterContext = {
        operationId: "discovery.apify",
        traceId: "discovery.apify",
        spaceId: scope.spaceId,
        userId,
        signal: AbortSignal.timeout((APIFY_TIMEOUT_SECONDS + 30) * 1000),
        connectedConnections: [
          {
            id: connection.id,
            connectorId: "composio",
            externalId: connection.provider,
            displayName: connection.displayName,
            ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
          },
        ],
        connectedProviders: [connection.provider],
      };

      const cities = [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string =>
        Boolean(city),
      );
      const places: (string | undefined)[] = cities.length > 0 ? cities : [undefined];
      const share = Math.max(1, Math.ceil(limit / places.length));

      const runs = await Promise.all(
        places.map(async (place) => {
          for await (const event of composio.execute(
            {
              tool: APIFY_RUN_ACTOR_TOOL,
              args: {
                actorId,
                input: apifyCompaniesInput(criteria, place, share),
                limit: Math.min(share, MAX_PER_RUN),
                maxItems: Math.min(share, MAX_PER_RUN),
                timeout: APIFY_TIMEOUT_SECONDS,
                format: "json",
              },
              executionId: randomUUID(),
            },
            context,
          )) {
            if (event.type === "error") throw new Error(event.message);
            if (event.type === "result") {
              const data = (event.data as { data?: unknown } | null)?.data ?? event.data;
              return Array.isArray(data) ? (data as unknown[]) : [];
            }
          }
          throw new Error("Apify ended without a result.");
        }),
      );

      const rows = runs.flat();
      const named = rows
        .map(companyOf)
        .filter((company): company is FoundCompany => company !== null);
      const placed = named.filter(
        (company) => inPlace(company, criteria) && fitsProfile(company, criteria),
      );
      onStats?.({ returned: rows.length, named: named.length, inPlace: placed.length });
      return placed.slice(0, limit);
    },
  };
}

/** Sends a search to the Apify provider when the round asks for it, and to the data service otherwise. */
export function routeDiscovery(providers: {
  dataService: DiscoveryProvider;
  apify: DiscoveryProvider;
  /** The Federal Revenue's own data imported into the database, when this deployment has it. */
  registryBase?:
    | (DiscoveryProvider & { covers(criteria: DiscoveryCriteria): Promise<boolean> })
    | undefined;
  /** Public contracts of the national procurement portal. */
  tenders?: DiscoveryProvider | undefined;
  /** Financing BNDES contracted, from its open data. */
  bndes?: DiscoveryProvider | undefined;
}): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      // A signal goes where its recipe looks; a source this deployment lacks finds nothing, instead of searching
      // somewhere the person did not choose.
      const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
      const bySource =
        recipe?.source === "registry" || criteria.via === "registry"
          ? providers.registryBase
          : recipe?.source === "tenders"
            ? providers.tenders
            : recipe?.source === "bndes"
              ? providers.bndes
              : null;
      if (bySource !== null) {
        return bySource ? bySource.search(criteria, limit, onCost, onStats, scope) : [];
      }
      // A search by CNAE that chose no source (a bot's, or one saved before the base held its state) is answered by
      // the base wherever it can be: the map finds only the companies that happen to be on it.
      const base = providers.registryBase;
      if (criteria.via === undefined && base && (await base.covers(criteria))) {
        return base.search(criteria, limit, onCost, onStats, scope);
      }
      const provider = criteria.via === "apify" ? providers.apify : providers.dataService;
      return provider.search(criteria, limit, onCost, onStats, scope);
    },
  };
}
