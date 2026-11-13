import type { DiscoveryCriteria } from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { knownCnpjRoots } from "@althius/db";
import { runApifyActor } from "./apify-client.js";
import { DEFAULT_APIFY_ACTOR_GUPY } from "./composio-apify-collector.js";
import { companyOfGupyJob, gupyDiscoveryInput } from "./composio-apify-discovery.js";
import type {
  DiscoveryProvider,
  FoundCompany,
  LeftReason,
  SearchScope,
  SearchStats,
} from "./discovery-provider.js";
import { inPlace, normalizePlace } from "./discovery-provider.js";
import { asksRegistry, confirmInRegistry, type MapsFirstDeps } from "./platform-maps-discovery.js";
import { underCeiling } from "./provider-hold.js";

/** What the job service really billed on 12/11/2026 for each posting listed, in millionths of a US dollar. */
const JOB_COST_MICROS = 3_000;
/** The most roles one search looks for. */
const MAX_ROLES = 3;
/** The most postings one run of one role lists. */
const MAX_POSTINGS_PER_RUN = 60;
const JOBS_TIMEOUT_SECONDS = 120;
/** The least the service accepts as the most a run may cost; it bills only what the run lists. */
const MAX_CHARGE_PER_JOBS_RUN_USD = 0.5;

/**
 * Companies hiring for the roles of a search, from job postings, through the platform's own key. Each company is then
 * told apart in the Federal Revenue's data in its city, so the registry filters (activity, size, Simples) apply to it.
 */
export class PlatformJobsDiscovery implements DiscoveryProvider {
  constructor(
    private readonly deps: {
      prisma: MapsFirstDeps["prisma"];
      token: () => Promise<string | undefined>;
      fetcher?: typeof fetch;
      actorId?: string;
    },
  ) {}

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: SearchStats) => void,
    scope?: SearchScope,
  ): Promise<FoundCompany[]> {
    const roles = (criteria.jobRoles ?? []).slice(0, MAX_ROLES);
    if (roles.length === 0) {
      onStats?.({ returned: 0, named: 0, inPlace: 0 });
      return [];
    }
    const token = await this.deps.token();
    if (!token) throw new Error("Discovery jobs is not set up");
    const share = Math.min(
      MAX_POSTINGS_PER_RUN,
      Math.max(10, Math.ceil((limit * 4) / roles.length)),
    );
    // Each run may bill up to its own limit: that much room is kept under the monthly ceiling, and the cost replaces it.
    const rows = await underCeiling(
      scope?.ceiling?.hold,
      scope?.ceiling?.organizationId,
      "apify",
      Math.round(roles.length * MAX_CHARGE_PER_JOBS_RUN_USD * 1_000_000),
      async (spend) => {
        const found = (
          await Promise.all(
            roles.map((role) =>
              runApifyActor({
                token,
                actorId: this.deps.actorId ?? DEFAULT_APIFY_ACTOR_GUPY,
                input: gupyDiscoveryInput(role, share),
                timeoutSeconds: JOBS_TIMEOUT_SECONDS,
                maxChargeUsd: MAX_CHARGE_PER_JOBS_RUN_USD,
                ...(this.deps.fetcher ? { fetcher: this.deps.fetcher } : {}),
              }),
            ),
          )
        ).flat();
        spend(found.length * JOB_COST_MICROS);
        return found;
      },
    );
    scope?.onProviderCost?.("apify", rows.length * JOB_COST_MICROS);
    const signal = criteria.signal ?? "abertura-de-vagas";
    const named = rows
      .map((row) => companyOfGupyJob(row, signal))
      .filter((company): company is FoundCompany => company !== null);
    // A company counts once, and only with as many postings as the signal asks.
    const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
    const minPostings = recipe?.source === "jobs" ? (recipe.minPostings ?? 1) : 1;
    const postings = new Map<string, number>();
    for (const company of named) {
      const key = company.name.toLowerCase();
      postings.set(key, (postings.get(key) ?? 0) + 1);
    }
    const left: Partial<Record<LeftReason, number>> = {};
    const leave = (reason: LeftReason) => {
      left[reason] = (left[reason] ?? 0) + 1;
    };
    const seen = new Set<string>();
    const hiring = named.filter((company) => {
      const key = company.name.toLowerCase();
      if (seen.has(key) || (postings.get(key) ?? 0) < minPostings) return false;
      seen.add(key);
      if (inPlace(company, criteria)) return true;
      leave("place");
      return false;
    });
    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    // By city: the registry is asked city by city, by the companies' names.
    const byCity = new Map<
      string,
      { city: { name: string; state: string }; companies: FoundCompany[] }
    >();
    const found: FoundCompany[] = [];
    for (const company of hiring) {
      const place = normalizePlace(company.city, company.state, "BR");
      if (!place.city || !place.state) {
        if (asksRegistry(criteria)) leave("not_in_registry");
        else found.push(company);
        continue;
      }
      const key = `${place.city}|${place.state}`;
      const group = byCity.get(key) ?? {
        city: { name: place.city, state: place.state },
        companies: [],
      };
      group.companies.push(company);
      byCity.set(key, group);
    }
    for (const { city, companies } of byCity.values()) {
      found.push(
        ...(await confirmInRegistry(this.deps.prisma, companies, city, criteria, known, leave)),
      );
    }
    onStats?.({ returned: rows.length, named: named.length, inPlace: found.length, left });
    return found.slice(0, limit * 2);
  }
}
