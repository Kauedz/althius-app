import { EnrichmentCallError, enrichmentFailureKind } from "./enrichment.js";
import { APIFY_DISCOVERY_NOT_CONNECTED, isDisconnectedError } from "./composio-apify-discovery.js";
import type { DiscoveryCriteria } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import {
  APIFY_DEFAULT_TIMEOUT_SECONDS,
  APIFY_BASE_URL,
  runApifyActor,
} from "./apify-client.js";
import {
  companyOfGupyJob,
  employerNameFromPosting,
  isAtsOrJobBoardDomain,
  DEFAULT_APIFY_ACTOR_COMPANIES,
  apifyCompaniesInput,
  gupyDiscoveryInput,
} from "./composio-apify-discovery.js";
import { companyOf } from "./discovery-provider.js";
import { getLogger } from "@althius/logging";
import {
  ADS_ACTOR,
  adsInput,
  adsQueriesOf,
  companyOfGoogleAd,
  companyOfLinkedInAd,
  companyOfMetaAd,
  curiousCoderAdsInput,
  FALLBACK_ADS_ACTOR,
  GOOGLE_ADS_ACTOR,
  googleAdsInput,
  LINKEDIN_ADS_ACTOR,
  linkedInAdsInput,
} from "./platform-ads-discovery.js";
import { DEFAULT_APIFY_ACTOR_GUPY } from "./composio-apify-collector.js";
import type { SignalRegistryLookup } from "./searxng-firecrawl-discovery.js";

export type ApifyMacroKind = "jobs" | "ads" | "maps";


/** Why the Apify macro collector was skipped or failed, so a fallback is never silent. */
export function apifyMacroFailureCode(error: unknown): string {
  if (error instanceof EnrichmentCallError) {
    if (error.kind === "out_of_balance") return "apify_out_of_balance";
    if (error.kind === "not_configured") return "apify_not_configured";
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message === APIFY_DISCOVERY_NOT_CONNECTED || isDisconnectedError(error)) {
    return "apify_not_connected";
  }
  if (/out_of_balance|MONTHLY_TOTAL_USAGE_HARD_LIMIT/i.test(message)) return "apify_out_of_balance";
  if (enrichmentFailureKind(error) === "out_of_balance") return "apify_out_of_balance";
  if (enrichmentFailureKind(error) === "not_configured") return "apify_not_configured";
  return "apify_unavailable";
}

export type SourceChainEntry = {
  name: string;
  provider?: DiscoveryProvider | undefined;
};

/**
 * Tries collectors in order (typically Apify as the macro collector, then the current
 * SearXNG/Firecrawl or official source). A failure never returns an empty list silently:
 * `sourceFailure` is set when every source fails or is missing. A successful fallback does
 * not surface the earlier failure as `sourceFailure`.
 */
export async function searchWithSourceChain(
  sources: readonly SourceChainEntry[],
  criteria: DiscoveryCriteria,
  limit: number,
  onCost?: (micros: number) => void,
  onStats?: (stats: SearchStats) => void,
  scope?: Parameters<DiscoveryProvider["search"]>[4],
  missingCode = "source_missing",
): Promise<FoundCompany[]> {
  const failures: string[] = [];
  if (sources.length === 0 || sources.every((source) => !source.provider)) {
    onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: missingCode });
    return [];
  }
  for (const source of sources) {
    if (!source.provider) {
      failures.push(`${source.name}_source_missing`);
      continue;
    }
    try {
      let attemptFailure: string | undefined;
      const rows = await source.provider.search(
        criteria,
        limit,
        onCost,
        (stats) => {
          attemptFailure = stats.sourceFailure;
        },
        scope,
      );
      if (rows.length > 0) {
        onStats?.({ returned: rows.length, named: rows.length, inPlace: rows.length });
        return rows;
      }
      failures.push(attemptFailure ?? `${source.name}_empty`);
    } catch (error) {
      const code =
        source.name.startsWith("apify") || source.name === "apify"
          ? apifyMacroFailureCode(error)
          : `${source.name}_unavailable`;
      failures.push(code);
    }
  }
  onStats?.({
    returned: 0,
    named: 0,
    inPlace: 0,
    sourceFailure: failures[failures.length - 1] ?? missingCode,
  });
  return [];
}

/** Apify first, then the already-wired fallback (SearXNG/Firecrawl, official ads, maps). */
export function withApifyMacroFallback(input: {
  apify?: DiscoveryProvider | undefined;
  fallback?: DiscoveryProvider | undefined;
  missingCode: string;
}): DiscoveryProvider {
  return {
    async search(criteria, limit, onCost, onStats, scope) {
      return searchWithSourceChain(
        [
          { name: "apify", provider: input.apify },
          { name: "fallback", provider: input.fallback },
        ],
        criteria,
        limit,
        onCost,
        onStats,
        scope,
        input.missingCode,
      );
    },
  };
}


/** Official limits: a hard usage cap must not start a paid actor run. */
export async function assertApifyRunnable(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`${APIFY_BASE_URL}/users/me/limits`, {
    headers: { accept: "application/json", authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    throw new EnrichmentCallError("not_configured", "The data service key was rejected.", 401);
  }
  if (response.status === 402) {
    throw new EnrichmentCallError("out_of_balance", "The data service refused for payment.", 402);
  }
  if (!response.ok) return;
  const body = (await response.json().catch(() => null)) as
    | {
        data?: {
          current?: { monthlyUsageUsd?: number };
          monthlyUsageCreditsUsd?: number;
          maxMonthlyUsageUsd?: number;
          limits?: { monthlyUsageUsd?: number; maxMonthlyUsageUsd?: number };
        };
        current?: { monthlyUsageUsd?: number };
        effectivePlatformFeatures?: Record<string, { isEnabled?: boolean; disabledReasonType?: string }>;
      }
    | null;
  const data = body?.data ?? body;
  const reason = JSON.stringify(body ?? {});
  if (/MONTHLY_TOTAL_USAGE_HARD_LIMIT_EXCEEDED/i.test(reason)) {
    throw new EnrichmentCallError("out_of_balance", "The data service refused for payment.", 402);
  }
  const used = data && "current" in data ? (data.current as { monthlyUsageUsd?: number })?.monthlyUsageUsd : undefined;
  const cap =
    (data as { maxMonthlyUsageUsd?: number } | undefined)?.maxMonthlyUsageUsd ??
    (data as { monthlyUsageCreditsUsd?: number } | undefined)?.monthlyUsageCreditsUsd;
  if (typeof used === "number" && typeof cap === "number" && used >= cap) {
    throw new EnrichmentCallError("out_of_balance", "The data service refused for payment.", 402);
  }
}


async function enrichWithRegistry(
  company: FoundCompany,
  registry?: SignalRegistryLookup,
): Promise<FoundCompany> {
  if (!registry) return company;
  let cnpj = company.cnpj;
  let name = company.name;
  let city = company.city;
  let state = company.state;
  if (company.domain && !isAtsOrJobBoardDomain(company.domain)) {
    const rows = await registry.byDomain(company.domain).catch(() => []);
    const unique = rows.length === 1 ? rows[0] : undefined;
    if (unique?.cnpj) {
      cnpj = unique.cnpj;
      name = unique.legalName ?? name;
      city = unique.city ?? city;
      state = unique.state ?? state;
    }
  }
  if (!cnpj) {
    const found = await registry
      .byNamePlace({
        name: employerNameFromPosting(company.name),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        ...(company.domain ? { domain: company.domain } : {}),
      })
      .catch(() => null);
    if (found?.cnpj) {
      cnpj = found.cnpj;
      name = found.legalName ?? name;
      city = found.city ?? city;
      state = found.state ?? state;
    }
  }
  if (!cnpj) return company;
  return {
    ...company,
    name,
    cnpj,
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    profile: {
      ...company.profile,
      match: { method: "registry", confidence: 90, tier: "high" },
    },
  };
}

/** Token-based macro collector used when the operator vault has an Apify key. */
export function createTokenApifyMacro(deps: {
  token: () => Promise<string | undefined>;
  kind: ApifyMacroKind;
  fetchImpl?: typeof fetch;
  registry?: SignalRegistryLookup;
}): DiscoveryProvider {
  const fetchImpl = deps.fetchImpl ?? fetch;
  return {
    async search(criteria, limit, _onCost, onStats) {
      const token = await deps.token();
      if (!token) throw new EnrichmentCallError("not_configured", "The data service is not set up.", 401);
      await assertApifyRunnable(token, fetchImpl);
      const googleAds = deps.kind === "ads" && criteria.signal === "anuncios-google";
      const linkedInAds = deps.kind === "ads" && criteria.signal === "anuncios-linkedin";
      const metaAds = deps.kind === "ads" && !linkedInAds && !googleAds;
      const actorId =
        deps.kind === "jobs"
          ? DEFAULT_APIFY_ACTOR_GUPY
          : googleAds
            ? GOOGLE_ADS_ACTOR
            : linkedInAds
              ? LINKEDIN_ADS_ACTOR
              : metaAds
                ? ADS_ACTOR
                : DEFAULT_APIFY_ACTOR_COMPANIES;
      const queries = adsQueriesOf(criteria);
      const country = criteria.country ?? "BR";
      const input =
        deps.kind === "jobs"
          ? gupyDiscoveryInput((criteria.jobRoles ?? [criteria.query ?? "vaga"]).filter(Boolean)[0] ?? "vaga", limit)
          : googleAds
            ? googleAdsInput(queries, limit, country)
            : linkedInAds
              ? linkedInAdsInput(queries, limit, country)
              : metaAds
                ? curiousCoderAdsInput(queries, limit, country)
                : apifyCompaniesInput(criteria, criteria.city, limit);
      let rows: unknown[];
      try {
        rows = await runApifyActor({
          token,
          actorId,
          input,
          timeoutSeconds: APIFY_DEFAULT_TIMEOUT_SECONDS,
          fetcher: fetchImpl,
          ...(googleAds ? { maxChargeUsd: 0.25 } : {}),
        });
      } catch (error) {
        const status = error instanceof EnrichmentCallError ? error.status : undefined;
        if (!metaAds || (status !== 400 && status !== 404)) throw error;
        getLogger().warn("apify meta actor rejected input, trying fallback", {
          actor: ADS_ACTOR,
          status,
          fallback: FALLBACK_ADS_ACTOR,
        });
        rows = await runApifyActor({
          token,
          actorId: FALLBACK_ADS_ACTOR,
          input: adsInput(queries, limit),
          timeoutSeconds: APIFY_DEFAULT_TIMEOUT_SECONDS,
          fetcher: fetchImpl,
        });
      }
      const mapped = rows
        .map((row) =>
          deps.kind === "jobs"
            ? companyOfGupyJob(row, criteria.signal ?? "abertura-de-vagas")
            : googleAds
              ? companyOfGoogleAd(row, criteria.signal ?? "anuncios-google")
              : linkedInAds
                ? companyOfLinkedInAd(row, criteria.signal ?? "anuncios-linkedin")
                : deps.kind === "ads"
                  ? companyOfMetaAd(row, criteria.signal ?? "anuncios-meta")
                  : companyOf(row),
        )
        .filter((company): company is FoundCompany => company !== null);
      const shouldMatchRegistry = Boolean(deps.registry) && (deps.kind === "ads" || deps.kind === "jobs");
      const named = (
        shouldMatchRegistry
          ? await Promise.all(mapped.map((company) => enrichWithRegistry(company, deps.registry)))
          : mapped
      ).slice(0, limit);
      onStats?.({ returned: rows.length, named: named.length, inPlace: named.length });
      return named;
    },
  };
}
