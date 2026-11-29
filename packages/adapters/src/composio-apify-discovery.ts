// Finds companies through the workspace's own Apify, connected in Composio like any other app. Apify bills the
// workspace's account, so this search costs no platform credits. Each city is its own run, so a search over several
// cities of a state asks once per city and shares the limit between them.

import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { DiscoveryCriteria } from "@althius/contracts";
import { normalizeDomain, segmentById } from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { getLogger } from "@althius/logging";
import {
  APIFY_RUN_ACTOR_TOOL,
  APIFY_TIMEOUT_SECONDS,
  DEFAULT_APIFY_ACTOR_GUPY,
} from "./composio-apify-collector.js";
import type { MailConnection } from "./composio-email-sender.js";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import {
  companyOf,
  first,
  fitsProfile,
  inPlace,
  isoOf,
  parsePlace,
  record,
  stateCodeOf,
  text,
  withValue,
} from "./discovery-provider.js";

/** The Apify store actor that lists businesses from a map search, with their site, address and category. */
export const DEFAULT_APIFY_ACTOR_COMPANIES = "compass~crawler-google-places";

/** The key the runner reads to tell a missing connection from a failed search. */
export const APIFY_DISCOVERY_NOT_CONNECTED = "Apify is not connected";

/** Whether an error means a source has no key: the search found nothing there, it did not fail. */
function isNotSetUpError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not set up/i.test(message) || isDisconnectedError(error);
}

/** Tells whether an error means a discovery provider's connection is absent or inactive. */
export function isDisconnectedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return (
    lower.includes("not connected") ||
    lower.includes("no longer active") ||
    lower.includes("reconnect")
  );
}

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

export function gupyDiscoveryInput(role: string, limit: number): Record<string, unknown> {
  const q = role.trim();
  return {
    searchTerm: q,
    searchTerms: [q],
    query: q,
    sortBy: "newest",
    maxResults: limit,
    maxItems: limit,
    pageSize: limit,
    includeDescription: false,
  };
}


const ATS_DOMAIN = /(?:^|\.)((?:gupy|greenhouse|lever|workable|breezy|ashbyhq|pinpointhq|recruitee|jobvite|ultipro|adp|workday|successfactors|kenoby|convenia|pandape|99jobs)\.(?:io|com|co|net|com\.br)|linkedin\.com|indeed\.com|glassdoor\.com)$/i;

const CAREER_NAME_PREFIX =
  /^(?:carreiras?|careers?|vagas|jobs?|trabalhe(?:\s+(?:conosco|na|no|em))?|portal(?:\s+de\s+vagas)?)\s+/i;

/** Hosts of job boards and ATS pages, never used as the employer's own site. */
export function isAtsOrJobBoardDomain(domain: string | undefined): boolean {
  if (!domain) return false;
  const host = domain.replace(/^www\./, "").toLowerCase();
  return ATS_DOMAIN.test(host);
}

/** Employer website taken from a job posting, ignoring Gupy and other ATS hosts. */
export function employerDomainFromPosting(site: string | undefined): string | undefined {
  if (!site) return undefined;
  const domain = normalizeDomain(site) ?? undefined;
  if (!domain || isAtsOrJobBoardDomain(domain)) return undefined;
  return domain;
}

/** Career-page titles such as "Carreiras Decathlon" become the employer name "Decathlon". */
export function employerNameFromPosting(name: string): string {
  const trimmed = name.trim();
  const stripped = trimmed.replace(CAREER_NAME_PREFIX, "").trim();
  return stripped || trimmed;
}

export function companyOfGupyJob(row: unknown, signalId: string): FoundCompany | null {
  const item = record(row);
  if (!item) return null;
  // The job board names the company by its career page; older layouts by `companyName`.
  const name =
    first(item.companyName, item.empresa, item.careerPageDisplayName, item.careerPageName) ??
    (typeof item.company === "string" ? first(item.company) : undefined);
  const title = first(item.title, item.name, item.cargo);
  if (!name || !title) return null;

  const rawPlace = first(item.city, item.local);
  const rawState = first(item.stateCode, item.state);
  const parsed = parsePlace(rawPlace);
  const state = rawState ? stateCodeOf(rawState) : parsed.state;
  const city = parsed.city ?? (rawPlace ? rawPlace.trim() : undefined);

  const site = first(
    item.company_website,
    item.companyWebsite,
    item.website,
    item.companyUrl,
    item.website_url,
    item.company_domain,
    item.domain,
    item.careerPageWebsite,
  );
  const domain = employerDomainFromPosting(site);
  const employerName = employerNameFromPosting(name);

  const urls = [item.jobUrl, item.link, item.url, item.applicationUrl];
  const url = urls.map(text).find((u) => u && /^https?:\/\//i.test(u));
  const rawDate =
    item.publishedDate ?? item.publicationDate ?? item.publicadoEm ?? item.createdAt ?? item.date;
  const publishedAt = isoOf(rawDate);

  return {
    name: employerName,
    ...(domain ? { domain } : {}),
    ...withValue("city", city),
    ...withValue("state", state),
    evidence: {
      typeId: signalId,
      phrase: title.slice(0, 300),
      source: "vagas",
      ...(url ? { url } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    },
  };
}

export function createComposioApifyJobsDiscovery(deps: {
  /** The Composio provider, or undefined while it is not set up. */
  resolve: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  connections: ApifyDiscoveryConnections;
  actorId?: string;
}): DiscoveryProvider {
  const actorId = deps.actorId ?? DEFAULT_APIFY_ACTOR_GUPY;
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
      const roles = (criteria.jobRoles ?? []).slice(0, 3);
      if (roles.length === 0) {
        onStats?.({ returned: 0, named: 0, inPlace: 0 });
        return [];
      }
      const share = Math.max(1, Math.ceil(limit / roles.length));

      const rows: unknown[] = [];
      for (const role of roles) {
        const context: AdapterContext = {
          operationId: "discovery.apify.jobs",
          traceId: "discovery.apify.jobs",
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
        for await (const event of composio.execute(
          {
            tool: APIFY_RUN_ACTOR_TOOL,
            args: {
              actorId,
              input: gupyDiscoveryInput(role, share),
              limit: share,
              maxItems: share,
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
            if (Array.isArray(data)) rows.push(...data);
            break;
          }
        }
      }

      const named = rows
        .map((row) => companyOfGupyJob(row, criteria.signal ?? "abertura-de-vagas"))
        .filter((company): company is FoundCompany => company !== null);
      const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
      const minPostings = recipe?.source === "jobs" ? (recipe.minPostings ?? 1) : 1;
      const postings = new Map<string, number>();
      for (const company of named) {
        const key = company.name.toLowerCase();
        postings.set(key, (postings.get(key) ?? 0) + 1);
      }
      const seen = new Set<string>();
      const unique = named.filter((company) => {
        const key = company.name.toLowerCase();
        if (seen.has(key) || (postings.get(key) ?? 0) < minPostings) return false;
        seen.add(key);
        return true;
      });
      const placed = unique
        .filter((company) => inPlace(company, criteria))
        .map((company) => ({ ...company, postings: postings.get(company.name.toLowerCase()) }));
      onStats?.({ returned: rows.length, named: named.length, inPlace: placed.length });
      return placed.slice(0, limit);
    },
  };
}

/** Sends a search to the Apify provider when the round asks for it, and to the data service otherwise. */
export function routeDiscovery(providers: {
  dataService: DiscoveryProvider;
  apify: DiscoveryProvider;
  apifyJobs?: DiscoveryProvider;
  /** The Federal Revenue's own data imported into the database, when this deployment has it. */
  registryBase?:
    | (DiscoveryProvider & { covers(criteria: DiscoveryCriteria): Promise<boolean> })
    | undefined;
  /** Public contracts of the national procurement portal. */
  tenders?: DiscoveryProvider | undefined;
  /** Financing BNDES contracted, from its open data. */
  bndes?: DiscoveryProvider | undefined;
  /** Companies running ads now, from the Meta ads library. */
  ads?: DiscoveryProvider | undefined;
}): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      // A signal goes where its recipe looks; a source this deployment lacks finds nothing, instead of searching
      // somewhere the person did not choose.
      const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
      if (criteria.signal && !recipe) {
        onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "signal_source_missing" });
        return [];
      }
      if (recipe?.source === "jobs") {
        // Self-hosted SearXNG + Firecrawl only. Do not fall back to Treg or Apify, and do not
        // silently broaden a hiring search to the registry or an unverified source.
        if (!providers.apifyJobs) {
          onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "jobs_source_missing" });
          return [];
        }
        return providers.apifyJobs.search(criteria, limit, onCost, onStats, scope);
      }
      const bySource =
        recipe?.source === "registry" || criteria.via === "registry"
          ? providers.registryBase
          : recipe?.source === "tenders"
            ? providers.tenders
            : recipe?.source === "bndes"
              ? providers.bndes
              : recipe?.source === "ads"
                ? providers.ads
                : null;
      if (bySource !== null) {
        if (!bySource) {
          onStats?.({
            returned: 0,
            named: 0,
            inPlace: 0,
            sourceFailure: `${recipe?.source ?? "signal"}_source_missing`,
          });
          return [];
        }
        return bySource.search(criteria, limit, onCost, onStats, scope);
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
