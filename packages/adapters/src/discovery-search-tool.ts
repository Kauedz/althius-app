import type {
  CompanySizeCode,
  DataProvider,
  DiscoveryCascadeStep,
  DiscoveryCriteria,
  DiscoveryFunnel,
  DiscoveryFunnelActor,
  PostedWithin,
  YesNoAny,
} from "@althius/contracts";
import {
  cnpjRootOf,
  DISCOVERY_CASCADE_STEPS,
  normalizeDomain,
  POSTED_WITHIN_VALUES,
  resolveSegment,
  validatePorteSimplesCombination,
} from "@althius/contracts";
import {
  checkRoleCnaePlausibility,
  SIGNAL_DISCOVERY_RECIPES,
  validJobRolePlan,
} from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import { addCandidate, type Prisma } from "@althius/db";
import { getLogger } from "@althius/logging";
import { isDisconnectedError } from "./composio-apify-discovery.js";
import type { CascadeDeps } from "./discovery-cascade.js";
import { enrichAll } from "./discovery-cascade.js";
import type { DiscoveryCredits, DiscoveryReservation } from "./discovery-credits.js";
import { reserveDiscoveryCredits, settleDiscoveryCredits } from "./discovery-credits.js";
import {
  emptyDiscoveryFunnel,
  finishDiscoveryFunnel,
  recordDiscoveryStats,
} from "./discovery-funnel.js";
import type { DiscoveryProvider, FoundCompany, LeftReason } from "./discovery-provider.js";
import { cascadePreRegistryReason, registryRejectionReason } from "./discovery-provider.js";
import { scoreFoundCompanies } from "./discovery-ranking.js";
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
  /** How long one search may keep looking before it answers with what it has. */
  deadlineMs?: number;
};

export type DiscoverySearchInput = {
  spaceId: string;
  exactCount: number;
  /** Optional member & bot attribution preserved in the shared workspace credit ledger (G34). */
  userId?: string;
  botId?: string;
  /** One search asked once, such as a background job's run and call: a retry holds the same credits, not new ones. */
  idempotencyKey?: string;
  roles?: string[];
  postedWithin?: PostedWithin | "";
  /** The model's plan for the roles; checked here, and dropped for the dictionary when it does not hold. */
  rolePlan?: unknown;
  signal?: string;
  /** Free-text niche or activity (e.g. "importadoras"), answered by open web search confirmed in the Receita base. */
  query?: string;
  segment?: string;
  cnaes?: string[];
  cnaeScope?: "any" | "primary";
  state?: string;
  cities?: string[];
  districts?: string[];
  excludeCities?: string[];
  excludeDistricts?: string[];
  sizes?: CompanySizeCode[];
  capitalMin?: number;
  capitalMax?: number;
  branch?: "matriz" | "filial";
  openedFrom?: string;
  openedTo?: string;
  simples?: YesNoAny;
  mei?: YesNoAny;
  minRating?: number;
  hasWebsite?: boolean;
  hasPhone?: boolean;
  strictPlace?: boolean;
  excludeAlreadyInAccounts?: boolean;
  excludeDismissedAndSimilar?: boolean;
  savedSearchId?: string;
  savedSearchName?: string;
  alreadyConfirmed?: boolean;
  proceedDespiteImplausible?: boolean;
};

export function criteriaFromSearchInput(input: DiscoverySearchInput): DiscoveryCriteria {
  const anyInput = input as Record<string, unknown>;
  const roles = input.roles ?? (anyInput.jobRoles as string[] | undefined);
  const rawPostedWithin = input.postedWithin ?? (anyInput.postedWithin as string | undefined);
  const postedWithin = POSTED_WITHIN_VALUES.find((value) => value === rawPostedWithin);
  const rolePlan = input.rolePlan ? validJobRolePlan(input.rolePlan, roles ?? []) : undefined;
  const signal = input.signal ?? (anyInput.signalId as string | undefined);
  const rawSegment = input.segment ?? (anyInput.segmentId as string | undefined);
  const resolvedSegment = resolveSegment(rawSegment);
  const segment = resolvedSegment?.id ?? rawSegment;
  const industry = resolvedSegment?.industry;
  const minRating = input.minRating ?? (anyInput.minGoogleRating as number | undefined);
  const rawCnaes = input.cnaes ?? (anyInput.cnaeCodes as string[] | undefined);
  const cnaes = rawCnaes?.map((c) => c.replace(/\D/g, "")).filter(Boolean);
  const rawSizes = input.sizes ?? (anyInput.companySizes as string[] | undefined);
  const sizes = rawSizes?.map((s) => s.toLowerCase() as CompanySizeCode);
  const capitalMin = input.capitalMin;
  const capitalMax = input.capitalMax;
  const query = input.query?.trim();
  return {
    country: "BR",
    ...(signal ? { signal } : {}),
    ...(query ? { query } : {}),
    ...(roles?.length ? { jobRoles: roles } : {}),
    ...(postedWithin ? { postedWithin } : {}),
    ...(rolePlan ? { rolePlan } : {}),
    ...(segment ? { segment } : {}),
    ...(industry ? { industry } : {}),
    ...(cnaes?.length ? { cnaes } : {}),
    ...(input.cnaeScope ? { cnaeScope: input.cnaeScope } : {}),
    ...(input.state ? { state: input.state.toUpperCase() } : {}),
    ...(input.cities?.length ? { cities: input.cities } : {}),
    ...(input.districts?.length ? { districts: input.districts } : {}),
    ...(input.excludeCities?.length ? { excludeCities: input.excludeCities } : {}),
    ...(input.excludeDistricts?.length ? { excludeDistricts: input.excludeDistricts } : {}),
    ...(sizes?.length ? { sizes } : {}),
    ...(capitalMin !== undefined ? { capitalMin } : {}),
    ...(capitalMax !== undefined ? { capitalMax } : {}),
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
    ...(input.strictPlace ? { strictPlace: true } : {}),
  } as DiscoveryCriteria;
}

/**
 * Builds a DiscoverySearchInput directly from structured DiscoveryCriteria (e.g. from the Discovery UI tab),
 * ensuring direct UI searches and bot natural-language searches call the exact same discoverySearch pipeline.
 */
export function searchInputFromCriteria(
  spaceId: string,
  criteria: DiscoveryCriteria,
  exactCount: number,
  meta?: { savedSearchId?: string; savedSearchName?: string; idempotencyKey?: string },
): DiscoverySearchInput {
  return {
    spaceId,
    exactCount,
    ...(meta?.idempotencyKey ? { idempotencyKey: meta.idempotencyKey } : {}),
    ...(meta?.savedSearchId ? { savedSearchId: meta.savedSearchId } : {}),
    ...(meta?.savedSearchName ? { savedSearchName: meta.savedSearchName } : {}),
    ...(criteria.jobRoles?.length ? { roles: criteria.jobRoles } : {}),
    ...(criteria.postedWithin ? { postedWithin: criteria.postedWithin } : {}),
    ...(criteria.rolePlan ? { rolePlan: criteria.rolePlan } : {}),
    ...(criteria.signal ? { signal: criteria.signal } : {}),
    ...(criteria.query ? { query: criteria.query } : {}),
    ...(criteria.segment ? { segment: criteria.segment } : {}),
    ...(criteria.cnaes?.length ? { cnaes: criteria.cnaes } : {}),
    ...(criteria.cnaeScope ? { cnaeScope: criteria.cnaeScope } : {}),
    ...(criteria.state ? { state: criteria.state } : {}),
    ...(criteria.cities?.length
      ? { cities: criteria.cities }
      : criteria.city
        ? { cities: [criteria.city] }
        : {}),
    ...(criteria.districts?.length ? { districts: criteria.districts } : {}),
    ...(criteria.excludeCities?.length ? { excludeCities: criteria.excludeCities } : {}),
    ...(criteria.excludeDistricts?.length ? { excludeDistricts: criteria.excludeDistricts } : {}),
    ...(criteria.sizes?.length ? { sizes: criteria.sizes } : {}),
    ...(criteria.capitalMin !== undefined ? { capitalMin: criteria.capitalMin } : {}),
    ...(criteria.capitalMax !== undefined ? { capitalMax: criteria.capitalMax } : {}),
    ...(criteria.branch ? { branch: criteria.branch } : {}),
    ...(criteria.openedFrom ? { openedFrom: criteria.openedFrom } : {}),
    ...(criteria.openedTo ? { openedTo: criteria.openedTo } : {}),
    ...(criteria.simples === true
      ? { simples: "yes" as const }
      : criteria.simples === false
        ? { simples: "no" as const }
        : {}),
    ...(criteria.mei === true
      ? { mei: "yes" as const }
      : criteria.mei === false
        ? { mei: "no" as const }
        : {}),
    ...(criteria.minRating !== undefined ? { minRating: criteria.minRating } : {}),
    ...(criteria.hasWebsite ? { hasWebsite: true } : {}),
    ...(criteria.hasPhone ? { hasPhone: true } : {}),
    ...(criteria.strictPlace ? { strictPlace: true } : {}),
  };
}

export type DiscoverySearchResult = {
  ok: boolean;
  found: number;
  target: number;
  companies: FoundCompany[];
  explanation?: string;
  error?: string;
  stop?: boolean;
  reason?: string;
  guidance?: string;
  suggestions?: string[];
  warning?: string;
  /** What the companies delivered cost and what was given back for the ones not delivered. */
  credits?: { charged: number; refunded: number };
  /** How many the sources listed and why the rest were left out, so the reply can say what was missing. */
  funnel?: DiscoveryFunnel;
  /** Canonical G26 cascade order executed by this search. */
  cascadeSteps?: readonly DiscoveryCascadeStep[];
};

/** What each reason means, for the model to put in the person's words. */
const LEFT_REASONS: Record<LeftReason, string> = {
  no_site: "had no website on the map",
  rating: "had a lower map rating than asked",
  reviews: "had fewer map reviews than asked",
  not_in_registry: "could not be confirmed in the Federal Revenue's data",
  size: "were of another company size than asked",
  simples: "did not fit the Simples Nacional filter",
  mei: "did not fit the MEI filter",
  opened: "were opened outside the dates asked",
  posted: "had job postings older than the window asked",
  branch: "were not the kind of office asked (head office or branch)",
  activity: "were of another activity",
  closed: "were closed at the Federal Revenue since the last import",
  place: "were outside the place asked",
  known: "are already in the workspace",
  no_name: "had no usable company name",
  not_in_place: "were listed outside the place asked",
};

/** The funnel in one sentence, for an empty or short answer. */
export function funnelSentence(
  funnel: Pick<DiscoveryFunnel, "scraped" | "left">,
): string | undefined {
  const parts = (Object.entries(funnel.left) as [LeftReason, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => `${count} ${LEFT_REASONS[reason]}`);
  return funnel.scraped > 0 && parts.length > 0
    ? `The sources listed ${funnel.scraped} companies; ${parts.join("; ")}. Reply in one sentence with how many came, then offer one next step: loosen the filter that left the most out, or widen the place. Give these numbers only if asked.`
    : undefined;
}

/** The longest one search runs: past it, it answers with what it has, so a call never stays open. */
const SEARCH_DEADLINE_MS = 210_000;

/** Waits for a source at most `ms`: a source that takes longer counts as one that found nothing. */
async function withinTime<T>(ms: number, work: Promise<T[]>): Promise<T[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T[]>((resolve) => {
    timer = setTimeout(() => resolve([]), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    // A search that finishes after its time has nobody waiting: its failure must not stop the process.
    work.catch(() => undefined);
  }
}

/** Whether the Receita still has a company as active. Unknown, or a lookup that fails, counts as active. */
async function stillActive(registry: CascadeDeps["registry"], cnpj: string): Promise<boolean> {
  const record = await Promise.race([
    registry.lookup(cnpj).catch(() => undefined),
    new Promise<undefined>((resolve) =>
      setTimeout(() => resolve(undefined), LIVE_CHECK_TIMEOUT_MS),
    ),
  ]);
  const status = record?.status;
  return !status || status === "unknown" || /ativa/i.test(status);
}

/** How long the live check of one company may take before the import's word is kept. */
const LIVE_CHECK_TIMEOUT_MS = 4_000;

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

  // A signal with no way to find companies by it answers at once: nothing is held, nothing is searched.
  if (input.signal && !SIGNAL_DISCOVERY_RECIPES[input.signal]) {
    return {
      ok: false,
      found: 0,
      target,
      companies: [],
      error: `The signal "${input.signal}" cannot be used to find new companies yet.`,
      stop: true,
      reason: "signal_not_available",
      guidance: `Tell the person in plain words that finding companies by this signal is not available yet. Offer what works now: ${Object.keys(SIGNAL_DISCOVERY_RECIPES).join(", ")}, or the same search with the activity, place and registry filters and no signal. Never build the list with web searches or from memory, and do not call this again with another name for the same signal.`,
    } as DiscoverySearchResult;
  }

  // A job-openings search reads job boards by role: without roles there is nothing to search for, and the scrape
  // would come back with every job in the country. The bot is asked for the roles instead of an empty answer.
  const jobsRecipe = input.signal ? SIGNAL_DISCOVERY_RECIPES[input.signal] : undefined;
  if (jobsRecipe?.source === "jobs" && !(criteria.jobRoles?.length ?? 0)) {
    return {
      ok: false,
      found: 0,
      target,
      companies: [],
      error: "A job-openings search needs the job titles to look for.",
      reason: "job_roles_needed",
      guidance:
        'Call discovery_search again at once with roles: up to three job titles taken from the person\'s words, as they are written in Brazilian job posts (for sales: "Gerente comercial", "Executivo de vendas", "SDR"). Do not ask the person unless their words name no role or area at all.',
    } as DiscoverySearchResult;
  }

  // G26 porte x Simples Nacional validity check: block impossible combinations (e.g. MEI + non-Simples)
  // before reserving credits or running any source lookup, never returning a silent empty list.
  const porteSimplesCheck = validatePorteSimplesCombination({
    sizes: criteria.sizes,
    simples: criteria.simples,
    mei: criteria.mei,
    cnaes: criteria.cnaes,
  });
  if (!porteSimplesCheck.valid) {
    return {
      ok: false,
      found: 0,
      target,
      companies: [],
      error: porteSimplesCheck.message,
      stop: true,
      reason: porteSimplesCheck.reason,
      guidance: porteSimplesCheck.guidance,
      cascadeSteps: DISCOVERY_CASCADE_STEPS,
    };
  }

  const proceedDespiteImplausible = input.proceedDespiteImplausible === true;
  const plausibility = checkRoleCnaePlausibility({
    signal: input.signal,
    roles: criteria.jobRoles,
    cnaes: criteria.cnaes,
    segment: criteria.segment,
  });
  if (plausibility?.status === "implausible" && !proceedDespiteImplausible) {
    return {
      ok: false,
      found: 0,
      target,
      companies: [],
      error:
        plausibility.message ??
        "This job title does not fit the selected CNAE. Choose another title or CNAE before searching.",
      stop: true,
      reason: plausibility.reason,
      guidance: plausibility.guidance,
      suggestions: plausibility.suggestions,
    };
  }
  const plausibilityWarning =
    plausibility?.status === "implausible" && proceedDespiteImplausible
      ? (plausibility.message ?? "This job title does not fit the selected CNAE.")
      : plausibility?.status === "low"
        ? plausibility.message
        : undefined;

  // The credits for the companies asked for are held first; only the companies delivered are charged in the end.
  let held: DiscoveryReservation | undefined;
  if (deps.credits) {
    const reserved = await reserveDiscoveryCredits(deps.credits, {
      spaceId: input.spaceId,
      requested: target,
      criteria,
      source: `discovery_search:${input.spaceId}:${input.idempotencyKey ?? now.toISOString()}`,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.botId ? { botId: input.botId } : {}),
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
  /** What the platform's own paid services billed for this search, by service. */
  const providerMicros: Partial<Record<DataProvider, number>> = {};
  const settle = async (delivered: number) => {
    const total = Object.values(providerMicros).reduce((sum, micros) => sum + micros, 0);
    if (deps.credits && held?.entryId && total > 0) {
      await deps.credits.recordCost?.(held.entryId, BigInt(total)).catch(() => undefined);
      for (const [name, micros] of Object.entries(providerMicros) as [DataProvider, number][]) {
        if (micros <= 0) continue;
        await deps.credits
          .recordProviderCost?.({
            organizationId: await deps.credits.organizationOf(input.spaceId),
            provider: name,
            costMicros: micros,
            source: `discovery_search:${held.entryId}:${name}`,
          })
          .catch(() => undefined);
      }
    }
    return deps.credits && held
      ? await settleDiscoveryCredits(deps.credits, held, delivered).catch(() => undefined)
      : undefined;
  };

  const ceiling = deps.credits?.holdProviderCost
    ? {
        organizationId: await deps.credits.organizationOf(input.spaceId),
        hold: deps.credits.holdProviderCost,
      }
    : undefined;
  const deadline = Date.now() + (deps.deadlineMs ?? SEARCH_DEADLINE_MS);
  const funnel = emptyDiscoveryFunnel();
  const eligible: FoundCompany[] = [];
  const seenKeys = new Set<string>();
  const poolLimit = Math.min(Math.max(target * 3, 20), 60);
  const alreadyKnown = new Set<FoundCompany>();
  let finalCompanies: FoundCompany[] = [];

  try {
    for (const [providerIndex, provider] of providers.entries()) {
      if (eligible.length >= poolLimit) break;
      const remaining = Math.max(1, target - eligible.length);
      const startedAt = Date.now();
      const costBefore = Object.values(providerMicros).reduce((sum, micros) => sum + micros, 0);
      const actor: DiscoveryFunnelActor = {
        name: provider.name ?? `Source ${providerIndex + 1}`,
        status: "ok",
        rows: 0,
      };

      let batch: FoundCompany[] = [];
      const left = deadline - Date.now();
      if (left <= 0) {
        actor.status = "skipped";
        actor.seconds = 0;
        funnel.actors.push(actor);
        break;
      }
      try {
        batch = await withinTime(
          left,
          provider.search(
            criteria,
            remaining * 2,
            undefined,
            (stats) => recordDiscoveryStats(funnel, actor, stats),
            {
              spaceId: input.spaceId,
              deadlineMs: left,
              target,
              ...(ceiling ? { ceiling } : {}),
              onProviderCost: (provider, micros) => {
                // With a ceiling the source wrote the cost itself, as the call ended: it is not written twice.
                if (!ceiling) providerMicros[provider] = (providerMicros[provider] ?? 0) + micros;
              },
            },
          ),
        );
        actor.status = batch.length > 0 ? "ok" : "empty";
      } catch (error) {
        actor.status = isDisconnectedError(error) ? "skipped" : "error";
        if (!isDisconnectedError(error) && providers.length === 1) throw error;
      } finally {
        const spent = Object.values(providerMicros).reduce((sum, micros) => sum + micros, 0);
        if (spent > costBefore) actor.costMicros = spent - costBefore;
        actor.seconds = Number(((Date.now() - startedAt) / 1000).toFixed(2));
        funnel.actors.push(actor);
      }

      if (batch.length === 0) continue;

      // G26 cascade pre-Receita filtering in canonical order:
      // (a) activity/nicho & (b) signals already scoped provider.search;
      // now filter (c) location -> (d) Google rating -> (e) general contact before (f) Receita cross-check.
      const preRegistryBatch: FoundCompany[] = [];
      for (const company of batch) {
        const preReason = cascadePreRegistryReason(company, criteria);
        if (preReason) {
          funnel.left[preReason] = (funnel.left[preReason] ?? 0) + 1;
          continue;
        }
        preRegistryBatch.push(company);
      }
      if (preRegistryBatch.length === 0) continue;

      // Step (f): final Receita cross-check (estimated revenue by porte, capital, Simples/MEI, matriz/filial, address)
      const enriched =
        deps.cascade && criteria.country === "BR"
          ? await enrichAll(preRegistryBatch, deps.cascade)
          : preRegistryBatch;

      for (const company of enriched) {
        if (eligible.length >= poolLimit) break;

        const normDomain = company.domain ? normalizeDomain(company.domain) : null;
        const cnpjRoot = cnpjRootOf(company.cnpj);
        const key = normDomain ?? cnpjRoot ?? company.name.toLowerCase().trim();
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        // Post-Receita validation against full criteria (activity, location, rating, contact, Receita facts)
        const rejectReason = registryRejectionReason(company, criteria);
        if (rejectReason) {
          funnel.left[rejectReason] = (funnel.left[rejectReason] ?? 0) + 1;
          continue;
        }

        // Check workspace exclusions
        if (input.excludeDismissedAndSimilar ?? true) {
          const exclusionKeys = [
            ...(normDomain ? [{ domain: normDomain }] : []),
            ...(cnpjRoot ? [{ cnpjRoot }] : []),
          ];
          const excluded = await deps.prisma.discoveryExclusion.findFirst({
            where: {
              spaceId: input.spaceId,
              ...(exclusionKeys.length > 0 ? { OR: exclusionKeys } : { name: company.name.trim() }),
            },
          });
          if (excluded) {
            funnel.left.known = (funnel.left.known ?? 0) + 1;
            continue;
          }
        }

        // Check workspace accounts
        if (input.excludeAlreadyInAccounts ?? true) {
          const accountKeys = [
            ...(normDomain ? [{ domain: normDomain }] : []),
            ...(cnpjRoot ? [{ legalIdentifier: { startsWith: cnpjRoot } }] : []),
          ];
          const inAccounts = await deps.prisma.targetAccount.findFirst({
            where: {
              spaceId: input.spaceId,
              ...(accountKeys.length > 0 ? { OR: accountKeys } : { name: company.name.trim() }),
            },
          });
          if (inAccounts) {
            funnel.left.known = (funnel.left.known ?? 0) + 1;
            continue;
          }
        }

        // The monthly import may be weeks old: a company it lists is asked of the Receita now, and one closed since is not
        // delivered. A lookup that fails leaves the import's word.
        if (
          deps.cascade &&
          company.cnpj &&
          !(await stillActive(deps.cascade.registry, company.cnpj))
        ) {
          funnel.left.closed = (funnel.left.closed ?? 0) + 1;
          continue;
        }

        eligible.push(company);
      }
    }

    const preferEnterprise =
      (criteria.sizes?.length === 1 && criteria.sizes[0] === "demais") ||
      (criteria.capitalMin !== undefined && criteria.capitalMin >= 10_000_000);
    finalCompanies = scoreFoundCompanies(eligible, {
      now,
      postedWithin: criteria.postedWithin,
      plausibilityScore: plausibility?.score ?? 2,
      preferEnterprise,
    })
      .slice(0, target)
      .map(({ company, score }) => ({
        ...company,
        profile: {
          ...(company.profile ?? {}),
          searchScore: Number(score.toFixed(4)),
        },
      }));

    for (const company of finalCompanies) {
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

      if ("result" in candidateResult && candidateResult.result === "exists") {
        alreadyKnown.add(company);
      }
    }
  } catch (error) {
    // Nothing is delivered when the search breaks: the whole hold is given back.
    await settle(0);
    throw error;
  }

  finishDiscoveryFunnel(funnel, finalCompanies.length);
  const funnelSummary = `Funnel: ${funnel.scraped} listed, ${funnel.dateCut} outside the dates, ${funnel.placeCut} outside the place, ${funnel.titleOk} with a matching title, ${funnel.sectorOk} in the sector, ${funnel.matched} matched in the registry, ${funnel.shown} shown.`;
  const saveFunnel = async (credits?: { charged: number; refunded: number }) => {
    if (!input.savedSearchId || !deps.prisma.discoveryRound.update) return;
    const previous = await deps.prisma.discoveryRound
      .findUnique({ where: { id: input.savedSearchId } })
      .catch(() => null);
    const stats = {
      ...((previous?.lastRunStats ?? {}) as Record<string, unknown>),
      returned: funnel.scraped,
      named: funnel.titleOk,
      inPlace: funnel.sectorOk,
      added: funnel.shown,
      left: funnel.left,
      funnel,
      ...(credits ? { creditsCharged: credits.charged, creditsRefunded: credits.refunded } : {}),
    } as Prisma.InputJsonValue;
    await deps.prisma.discoveryRound
      .update({
        where: { id: input.savedSearchId },
        data: {
          lastRunAt: new Date(),
          lastRunStatus: funnel.shown > 0 ? "ok" : "empty",
          lastRunFound: funnel.shown,
          lastRunStats: stats,
        },
      })
      .catch(() => undefined);
  };

  getLogger().info("discovery search funnel", {
    target,
    listed: funnel.scraped,
    delivered: finalCompanies.length,
    left: JSON.stringify(funnel.left),
  });
  if (finalCompanies.length === 0) {
    const credits = await settle(0);
    await saveFunnel(credits);
    return {
      ok: true,
      found: 0,
      target,
      companies: [],
      explanation: [
        funnelSentence(funnel) ?? "No companies found matching the criteria in available sources.",
        funnelSummary,
      ].join(" "),
      funnel,
      cascadeSteps: DISCOVERY_CASCADE_STEPS,
      ...(plausibilityWarning ? { warning: plausibilityWarning } : {}),
      ...(credits ? { credits } : {}),
    };
  }

  const credits = await settle(
    finalCompanies.filter((company) => !alreadyKnown.has(company)).length,
  );
  await saveFunnel(credits);
  const shortfall =
    finalCompanies.length < target
      ? `Found ${finalCompanies.length} companies matching the criteria before primary sources were exhausted. Only new companies are charged; the rest of the ${target} asked for is given back.`
      : undefined;
  const explanation = shortfall
    ? [shortfall, funnelSummary, funnelSentence(funnel)].filter(Boolean).join(" ")
    : undefined;

  return {
    ok: true,
    found: finalCompanies.length,
    target,
    companies: finalCompanies,
    explanation,
    funnel,
    cascadeSteps: DISCOVERY_CASCADE_STEPS,
    ...(plausibilityWarning ? { warning: plausibilityWarning } : {}),
    ...(credits ? { credits } : {}),
  };
}
