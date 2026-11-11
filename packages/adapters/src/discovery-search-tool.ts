import type { CompanySizeCode, DiscoveryCriteria, YesNoAny } from "@althius/contracts";
import { cnpjRootOf, normalizeDomain, PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { addCandidate } from "@althius/db";
import { isDisconnectedError } from "./composio-apify-discovery.js";
import type { CascadeDeps } from "./discovery-cascade.js";
import { enrichAll } from "./discovery-cascade.js";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import { fitsRegistry } from "./discovery-provider.js";

type Db = Pick<
  PrismaClient,
  | "discoveryCandidate"
  | "discoveryExclusion"
  | "targetAccount"
  | "targetAccountSignal"
  | "discoveryRound"
>;

export type DiscoverySearchDeps = {
  prisma: Db;
  credits?: {
    organizationOf(spaceId: string): Promise<string>;
    spend(input: {
      organizationId: string;
      credits: number;
      action: string;
      spaceId: string;
      source: string;
    }): Promise<{ ok: boolean; entryId?: string | null }>;
    refund(entryId: string): Promise<void>;
  };
  providers?: DiscoveryProvider[];
  provider?: DiscoveryProvider;
  cascade?: CascadeDeps;
};

export type DiscoverySearchInput = {
  spaceId: string;
  exactCount: number;
  roles?: string[];
  signal?: string;
  segment?: string;
  cnaes?: string[];
  cnaeScope?: "any" | "primary";
  state?: string;
  cities?: string[];
  districts?: string[];
  excludeCities?: string[];
  excludeDistricts?: string[];
  sizes?: CompanySizeCode[];
  branch?: "matriz" | "filial";
  openedFrom?: string;
  openedTo?: string;
  simples?: YesNoAny;
  mei?: YesNoAny;
  minRating?: number;
  hasWebsite?: boolean;
  hasPhone?: boolean;
  excludeAlreadyInAccounts?: boolean;
  excludeDismissedAndSimilar?: boolean;
  savedSearchId?: string;
  savedSearchName?: string;
  alreadyConfirmed?: boolean;
};

export function criteriaFromSearchInput(input: DiscoverySearchInput): DiscoveryCriteria {
  const anyInput = input as Record<string, unknown>;
  const roles = input.roles ?? (anyInput.jobRoles as string[] | undefined);
  const signal = input.signal ?? (anyInput.signalId as string | undefined);
  const segment = input.segment ?? (anyInput.segmentId as string | undefined);
  const minRating = input.minRating ?? (anyInput.minGoogleRating as number | undefined);
  const rawCnaes = input.cnaes ?? (anyInput.cnaeCodes as string[] | undefined);
  const cnaes = rawCnaes?.map((c) => c.replace(/\D/g, "")).filter(Boolean);
  const rawSizes = input.sizes ?? (anyInput.companySizes as string[] | undefined);
  const sizes = rawSizes?.map((s) => s.toLowerCase() as CompanySizeCode);
  return {
    country: "BR",
    ...(signal ? { signal } : {}),
    ...(roles?.length ? { jobRoles: roles } : {}),
    ...(segment ? { segment } : {}),
    ...(cnaes?.length ? { cnaes } : {}),
    ...(input.cnaeScope ? { cnaeScope: input.cnaeScope } : {}),
    ...(input.state ? { state: input.state.toUpperCase() } : {}),
    ...(input.cities?.length ? { cities: input.cities } : {}),
    ...(input.districts?.length ? { districts: input.districts } : {}),
    ...(input.excludeCities?.length ? { excludeCities: input.excludeCities } : {}),
    ...(input.excludeDistricts?.length ? { excludeDistricts: input.excludeDistricts } : {}),
    ...(sizes?.length ? { sizes } : {}),
    ...(input.branch ? { branch: input.branch } : {}),
    ...(input.openedFrom ? { openedFrom: input.openedFrom } : {}),
    ...(input.openedTo ? { openedTo: input.openedTo } : {}),
    ...(input.simples === "yes"
      ? { simples: true }
      : input.simples === "no"
        ? { simples: false }
        : {}),
    ...(input.mei === "yes" ? { mei: true } : input.mei === "no" ? { mei: false } : {}),
    ...(minRating !== undefined ? { minRating } : {}),
    ...(input.hasWebsite ? { hasWebsite: true } : {}),
    ...(input.hasPhone ? { hasPhone: true } : {}),
  } as DiscoveryCriteria;
}

export type DiscoverySearchResult = {
  ok: boolean;
  found: number;
  target: number;
  companies: FoundCompany[];
  explanation?: string;
  error?: string;
};

export async function discoverySearch(
  deps: DiscoverySearchDeps,
  input: DiscoverySearchInput,
): Promise<DiscoverySearchResult> {
  const target = Math.max(1, input.exactCount);
  const criteria = criteriaFromSearchInput(input);
  const now = new Date();

  const providers: DiscoveryProvider[] = deps.providers ?? (deps.provider ? [deps.provider] : []);
  if (providers.length === 0) {
    return {
      ok: false,
      found: 0,
      target,
      companies: [],
      error: "Discovery search is not set up.",
    };
  }

  let spentEntryId: string | null = null;
  if (deps.credits) {
    const orgId = await deps.credits.organizationOf(input.spaceId);
    const spent = await deps.credits.spend({
      organizationId: orgId,
      credits: PLATFORM_ACTION_CREDITS["discovery.search"],
      action: "discovery.search",
      spaceId: input.spaceId,
      source: `discovery_search:${input.spaceId}:${now.toISOString()}`,
    });
    if (!spent.ok) {
      return {
        ok: false,
        found: 0,
        target,
        companies: [],
        error: "Not enough credits to run search.",
      };
    }
    spentEntryId = spent.entryId ?? null;
  }

  const collected: FoundCompany[] = [];
  const seenKeys = new Set<string>();

  try {
    for (const provider of providers) {
      if (collected.length >= target) break;
      const remaining = target - collected.length;

      let batch: FoundCompany[] = [];
      try {
        batch = await provider.search(criteria, remaining * 2, undefined, undefined, {
          spaceId: input.spaceId,
        });
      } catch (error) {
        if (isDisconnectedError(error)) {
          // Fall back to subsequent primary provider gracefully without aborting
          continue;
        }
        if (providers.length === 1) {
          throw error;
        }
        continue;
      }

      if (batch.length === 0) continue;

      // Optional cascade enrichment
      const enriched =
        deps.cascade && criteria.country === "BR" ? await enrichAll(batch, deps.cascade) : batch;

      for (const company of enriched) {
        if (collected.length >= target) break;

        const normDomain = company.domain ? normalizeDomain(company.domain) : null;
        const cnpjRoot = cnpjRootOf(company.cnpj);
        const key = normDomain ?? cnpjRoot ?? company.name.toLowerCase().trim();
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        // Criteria validation against registry facts
        if (!fitsRegistry(company, criteria)) continue;

        // Check workspace exclusions
        if (input.excludeDismissedAndSimilar ?? true) {
          const excluded = await deps.prisma.discoveryExclusion.findFirst({
            where: {
              spaceId: input.spaceId,
              OR: [
                ...(normDomain ? [{ domain: normDomain }] : []),
                ...(cnpjRoot ? [{ cnpjRoot }] : []),
              ],
            },
          });
          if (excluded) continue;
        }

        // Check workspace accounts
        if (input.excludeAlreadyInAccounts ?? true) {
          const inAccounts = await deps.prisma.targetAccount.findFirst({
            where: {
              spaceId: input.spaceId,
              OR: [
                ...(normDomain ? [{ domain: normDomain }] : []),
                ...(cnpjRoot ? [{ legalIdentifier: { startsWith: cnpjRoot } }] : []),
              ],
            },
          });
          if (inAccounts) continue;
        }

        // Persist as candidate
        const candidateResult = await addCandidate(
          deps.prisma as unknown as Parameters<typeof addCandidate>[0],
          input.spaceId,
          {
            name: company.name,
            ...(company.domain ? { domain: company.domain } : {}),
            ...(company.cnpj ? { cnpj: company.cnpj } : {}),
            ...(company.industry ? { segment: company.industry } : {}),
            ...(company.evidence ? { evidence: company.evidence } : {}),
            ...(company.description ? { description: company.description.slice(0, 1000) } : {}),
            ...(company.employees !== undefined ? { employees: company.employees } : {}),
            ...(company.taxRegime ? { taxRegime: company.taxRegime } : {}),
            reason: input.savedSearchName ?? "Direct search",
            ...(input.savedSearchId ? { roundId: input.savedSearchId } : {}),
            ...(company.profile && Object.keys(company.profile).length > 0
              ? { profile: company.profile }
              : {}),
            ...(company.location || company.city || company.state
              ? {
                  location: {
                    ...(company.city ? { city: company.city } : {}),
                    ...(company.state ? { state: company.state } : {}),
                    ...(company.country ? { country: company.country } : {}),
                    ...(company.location ?? {}),
                  },
                }
              : {}),
          },
          { source: "bot", createdByBotId: null, createdByUserId: null },
        );

        if ("result" in candidateResult && candidateResult.result === "added") {
          collected.push(company);
        } else if ("result" in candidateResult && candidateResult.result === "exists") {
          // Already exists in candidate pool
          collected.push(company);
        }
      }
    }
  } catch (error) {
    if (spentEntryId && deps.credits) {
      await deps.credits.refund(spentEntryId).catch(() => undefined);
    }
    throw error;
  }

  if (collected.length === 0) {
    if (spentEntryId && deps.credits) await deps.credits.refund(spentEntryId);
    return {
      ok: true,
      found: 0,
      target,
      companies: [],
      explanation: "No companies found matching the criteria in available sources.",
    };
  }

  const finalCompanies = collected.slice(0, target);
  const explanation =
    finalCompanies.length < target
      ? `Found ${finalCompanies.length} companies matching the criteria before primary sources were exhausted.`
      : undefined;

  return {
    ok: true,
    found: finalCompanies.length,
    target,
    companies: finalCompanies,
    ...(explanation ? { explanation } : {}),
  };
}
