import type { CompanySizeCode, DiscoveryCriteria, YesNoAny } from "@althius/contracts";
import { cnpjRootOf, normalizeDomain } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { addCandidate } from "@althius/db";
import { isDisconnectedError } from "./composio-apify-discovery.js";
import type { CascadeDeps } from "./discovery-cascade.js";
import { enrichAll } from "./discovery-cascade.js";
import type { DiscoveryCredits, DiscoveryReservation } from "./discovery-credits.js";
import { reserveDiscoveryCredits, settleDiscoveryCredits } from "./discovery-credits.js";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import { fitsRegistry } from "./discovery-provider.js";
import { NOT_SET_UP } from "./not-set-up.js";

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
  credits?: DiscoveryCredits;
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
  /** What the companies delivered cost and what was given back for the ones not delivered. */
  credits?: { charged: number; refunded: number };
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
      ...NOT_SET_UP,
    };
  }

  // The credits for the companies asked for are held first; only the companies delivered are charged in the end.
  let held: DiscoveryReservation | undefined;
  if (deps.credits) {
    const reserved = await reserveDiscoveryCredits(deps.credits, {
      spaceId: input.spaceId,
      requested: target,
      source: `discovery_search:${input.spaceId}:${now.toISOString()}`,
    });
    if (!reserved.ok) {
      return {
        ok: false,
        found: 0,
        target,
        companies: [],
        error: "Not enough credits to run search.",
      };
    }
    held = reserved.reservation;
  }
  const settle = async (delivered: number) =>
    deps.credits && held
      ? await settleDiscoveryCredits(deps.credits, held, delivered).catch(() => undefined)
      : undefined;

  const collected: FoundCompany[] = [];
  const alreadyKnown = new Set<FoundCompany>();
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
          // Already exists in candidate pool: shown, but not new, so it is not charged.
          collected.push(company);
          alreadyKnown.add(company);
        }
      }
    }
  } catch (error) {
    // Nothing is delivered when the search breaks: the whole hold is given back.
    await settle(0);
    throw error;
  }

  if (collected.length === 0) {
    const credits = await settle(0);
    return {
      ok: true,
      found: 0,
      target,
      companies: [],
      explanation: "No companies found matching the criteria in available sources.",
      ...(credits ? { credits } : {}),
    };
  }

  const finalCompanies = collected.slice(0, target);
  const credits = await settle(
    finalCompanies.filter((company) => !alreadyKnown.has(company)).length,
  );
  const explanation =
    finalCompanies.length < target
      ? `Found ${finalCompanies.length} companies matching the criteria before primary sources were exhausted. Only new companies are charged; the rest of the ${target} asked for is given back.`
      : undefined;

  return {
    ok: true,
    found: finalCompanies.length,
    target,
    companies: finalCompanies,
    ...(explanation ? { explanation } : {}),
    ...(credits ? { credits } : {}),
  };
}
