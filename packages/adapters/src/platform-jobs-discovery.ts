import type { DiscoveryCriteria } from "@althius/contracts";
import { segmentCnaes } from "@althius/contracts";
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
import { fitsRegistry, inPlace, normalizePlace } from "./discovery-provider.js";
import { asksRegistry, confirmInRegistry, type MapsFirstDeps } from "./platform-maps-discovery.js";
import { underCeiling } from "./provider-hold.js";

/** What the job service really billed on 12/11/2026 for each posting listed, in millionths of a US dollar. */
const JOB_COST_MICROS = 3_000;
/** The most roles one search looks for. */
const MAX_ROLES = 3;
/** The most postings one run of one role lists. */
const MAX_POSTINGS_PER_RUN = 120;
const JOBS_TIMEOUT_SECONDS = 120;
/** The least the service accepts as the most a run may cost; it bills only what the run lists. */
const MAX_CHARGE_PER_JOBS_RUN_USD = 0.5;

const ATS_OR_STAFFING_NAME =
  /^(abler(\s+vagas)?|gupy|vagas\.com(\.br)?|infojobs|catho|randstad|adecco|manpower|michael\s+page|robert\s+half|page\s+personnel|robertwalters|hays|sagarh)$/i;

const foldText = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Ensures Gupy's fuzzy search did not return an unrelated job title that lacks the asked role keywords. */
function titleMatchesRoles(title: string | undefined, roles: string[]): boolean {
  if (!title) return false;
  const foldedTitle = foldText(title);
  const titleWords = new Set(foldedTitle.split(/[^a-z0-9]+/).filter(Boolean));
  const stop = new Set(["de", "da", "do", "dos", "das", "em", "para", "e", "jr", "pl", "sr"]);
  return roles.some((role) => {
    const tokens = foldText(role)
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 2 && !stop.has(token));
    if (tokens.length === 0) return true;
    return tokens.some((token) =>
      token.length >= 3 ? foldedTitle.includes(token) : titleWords.has(token),
    );
  });
}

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
    const segCnaes = !criteria.cnaes?.length ? [...segmentCnaes(criteria.segment)] : [];
    const effectiveCriteria: DiscoveryCriteria =
      segCnaes.length > 0 ? { ...criteria, cnaes: segCnaes } : criteria;
    const isNarrowed = Boolean(
      asksRegistry(effectiveCriteria) || criteria.state || (criteria.cities?.length ?? 0) > 0,
    );
    const share = Math.min(
      MAX_POSTINGS_PER_RUN,
      Math.max(10, Math.ceil((limit * (isNarrowed ? 12 : 4)) / roles.length)),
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
    const asksHrSector = (effectiveCriteria.cnaes ?? []).some((c) => c.startsWith("78"));
    const named = rows
      .map((row) => companyOfGupyJob(row, signal))
      .filter((company): company is FoundCompany => {
        if (!company) return false;
        if (!asksHrSector && ATS_OR_STAFFING_NAME.test(company.name.trim())) return false;
        return titleMatchesRoles(company.evidence?.phrase, roles);
      });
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
      const place = normalizePlace(company.city, company.state, "BR");
      // Only discard on posting city before registry enrichment when the posting specifies an explicit city/state outside
      // criteria; remote / unspecified postings get checked against their CNPJ headquarters first.
      if (place.city && place.state && !inPlace(company, effectiveCriteria)) {
        leave("place");
        return false;
      }
      return true;
    });
    const known = new Set(scope ? await knownCnpjRoots(this.deps.prisma, scope.spaceId) : []);
    // Group by city+state when present, or state/country when remote or unspecified, so trigram lookup resolves CNPJ.
    const byPlace = new Map<
      string,
      { city: { name?: string; state?: string }; companies: FoundCompany[] }
    >();
    const found: FoundCompany[] = [];
    for (const company of hiring) {
      const place = normalizePlace(company.city, company.state, "BR");
      const cityKey =
        place.city && !/remoto|remote|hibrido|home office/i.test(place.city)
          ? place.city
          : undefined;
      const stateKey = place.state ?? effectiveCriteria.state;
      const key = `${cityKey ?? ""}|${stateKey ?? ""}`;
      const group = byPlace.get(key) ?? {
        city: { ...(cityKey ? { name: cityKey } : {}), ...(stateKey ? { state: stateKey } : {}) },
        companies: [],
      };
      group.companies.push(company);
      byPlace.set(key, group);
    }
    for (const { city, companies } of byPlace.values()) {
      const confirmed = await confirmInRegistry(
        this.deps.prisma,
        companies,
        city,
        effectiveCriteria,
        known,
        leave,
      );
      for (const company of confirmed) {
        if (!asksHrSector && company.profile?.cnae?.code?.startsWith("78")) {
          leave("activity");
          continue;
        }
        if (!fitsRegistry(company, effectiveCriteria)) {
          leave(company.cnpj ? "place" : "not_in_registry");
          continue;
        }
        found.push(company);
      }
    }
    onStats?.({ returned: rows.length, named: named.length, inPlace: found.length, left });
    return found.slice(0, limit * 2);
  }
}
