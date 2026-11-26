import type {
  DataProvider,
  DiscoveryCriteria,
  DiscoveryFunnelActor,
  RoundRunStatus,
  RoundStats,
} from "@althius/contracts";
import {
  applyDiscoveryDefaults,
  brlCentsToMicros,
  CandidateProfileSchema,
  DEFAULT_PROVIDER_COST_CAP_BRL_CENTS,
  DiscoveryCriteriaSchema,
  evaluateDiscoveryCondition,
  planDiscoverySearch,
  receitaMatchPersisted,
  sanitizeCandidateProfile,
  caveatsForCompany,
  caveatsForUnverifiedRequirements,
  UNVERIFIED_CNPJ_CAVEAT,
  failedReceitaBulkCuts,
  isCadastralRequirement,
  mergeCaveats,
  needsMapsRating,
  sortSignalsByRarity,
  type ExecutionCase,
  type ResultBucket,
} from "@althius/contracts";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  addCandidate,
  claimDueRounds,
  discoveryCostBrlMicrosSince,
  finishRound,
  providerCostCapBrlMicros,
  reportRoundProgress,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import type { CompanyRegistryProvider } from "./company-registry.js";
import {
  bucketAfterReceitaConfirmation,
  criteriaByRoundIds,
  hasUnverifiedRequiredFilter,
  repairReceitaReviewCandidates,
} from "./receita-review-repair.js";
import { isDisconnectedError } from "./composio-apify-discovery.js";
import type { CnpjFinder } from "./discovery-cascade.js";
import { enrichAll, type ReceitaLookupMemo } from "./discovery-cascade.js";
import type { DiscoveryReservation } from "./discovery-credits.js";
import { reserveDiscoveryCredits, settleDiscoveryCredits } from "./discovery-credits.js";
import { verifyDiscoveryRequirements } from "./discovery-verifiers.js";
import type { MapsRatingVerifier } from "./maps-rating-verifier.js";
import {
  emptyDiscoveryFunnel,
  finishDiscoveryFunnel,
  recordDiscoveryStats,
} from "./discovery-funnel.js";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";
import {
  cascadePreRegistryReason,
  fitsRegistry,
  isSizeUnconfirmed,
  normalizePlace,
} from "./discovery-provider.js";
import { EnrichmentCallError } from "./enrichment.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import type { PostalCodeProvider } from "./postal-code.js";

type Round = Awaited<ReturnType<typeof claimDueRounds>>[number];

export type DiscoveryRunnerDeps = {
  prisma: PrismaClient;
  provider: DiscoveryProvider;
  credits: EnrichmentCredits;
  now?: () => Date;
  /** The second step: the CNPJ and the registry's facts of each company found. Absent, companies keep what the map said. */
  cascade?:
    | {
        cnpj: CnpjFinder;
        registry: CompanyRegistryProvider;
        /** Places a company with no point on the map at its CEP's. */
        postalCodes?: PostalCodeProvider | undefined;
      }
    | undefined;
  /** Tells the open screens that a space's accounts or candidates changed. */
  onChange?: ((spaceId: string) => Promise<void>) | undefined;
  /** Per-lead Google Maps rating, used only after cheap Receita cuts pass. */
  mapsRating?: MapsRatingVerifier | undefined;
};

/** `known`: companies the workspace already had that the run found again (present only when there were some). */
export type RoundRun = {
  roundId: string;
  status: RoundRunStatus;
  found: number;
  known?: number;
  /** What the delivered companies cost and what was given back; absent for a run that held no credits. */
  credits?: { charged: number; refunded: number };
};

/** The key the service's own "not set up" error carries, so a missing key is told apart from a failed search. */
const NOT_SET_UP = ["Enrichment is not set up", "Apify is not connected"];

function isNotSetUp(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return NOT_SET_UP.includes(message) || isDisconnectedError(error);
}

/** The signals a search should run, in order, at most six, with `signal` kept for older rows. */
function signalsToSearch(criteria: DiscoveryCriteria): string[] {
  const raw = [...(criteria.signals ?? []), ...(criteria.signal ? [criteria.signal] : [])];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return sortSignalsByRarity(out).slice(0, 6);
}

function signalSourceName(criteria: DiscoveryCriteria, fallback: string): string {
  const source = criteria.signal
    ? SIGNAL_DISCOVERY_RECIPES[criteria.signal]?.source
    : signalsToSearch(criteria)
        .map((id) => SIGNAL_DISCOVERY_RECIPES[id]?.source)
        .find(Boolean);
  switch (source) {
    case "jobs":
      return "jobs";
    case "registry":
      return "registry";
    case "tenders":
      return "public_tenders";
    case "bndes":
      return "public_financing";
    case "ads":
      return "ads";
    default:
      return fallback;
  }
}

/**
 * Runs one round: takes the credits for the search, looks, keeps the companies that are new to the workspace and
 * gives the credits back when the search found nothing, so a workspace pays only for answers. Whatever happens, the
 * round is let go with how it went, so the screen can say.
 */
export async function runRound(
  deps: DiscoveryRunnerDeps,
  round: Round,
  now: Date,
): Promise<RoundRun> {
  let stats:
    | Pick<
        RoundStats,
        | "returned"
        | "named"
        | "inPlace"
        | "confirmed"
        | "left"
        | "widenedTo"
        | "matchedHigh"
        | "matchedMedium"
        | "matchedLow"
        | "fromCache"
      >
    | undefined;
  let cost = 0;
  let added = 0;
  let known = 0;
  let confirmed = 0;
  let reviewAdded = 0;
  let rejected = 0;
  let skipped = 0;
  let plan = planDiscoverySearch({});
  const funnel = emptyDiscoveryFunnel();
  const actor: DiscoveryFunnelActor = {
    name: deps.provider.name ?? "Source 1",
    status: "ok",
    rows: 0,
  };
  const searchStartedAt = Date.now();
  // What was held for the companies asked for; settled once, by what the run delivered.
  let held: DiscoveryReservation | undefined;
  const done = async (status: RoundRunStatus, found = 0, knownCount = 0): Promise<RoundRun> => {
    const credits = held
      ? await settleDiscoveryCredits(deps.credits, held, found).catch(() => undefined)
      : undefined;
    finishDiscoveryFunnel(funnel, found);
    if (!funnel.actors.some((item) => item.name === actor.name)) {
      actor.seconds = Number(((Date.now() - searchStartedAt) / 1000).toFixed(2));
      if (cost > 0) actor.costMicros = cost;
      funnel.actors.push(actor);
    }
    await finishRound(
      deps.prisma,
      round,
      {
        status,
        found,
        stats: {
          ...(stats ?? { returned: 0, named: 0, inPlace: 0 }),
          added: found,
          funnel,
          ...(knownCount ? { known: knownCount } : {}),
          ...(credits
            ? { creditsCharged: credits.charged, creditsRefunded: credits.refunded }
            : {}),
          analyzed: added + known + reviewAdded + rejected + skipped || stats?.returned || 0,
          review: reviewAdded,
          rejected,
          skipped,
          executionCase: plan.case as ExecutionCase,
          ...(held?.limited ? { creditsLimited: true } : {}),
          requested: held?.asked ?? round.maxResults,
          reserved: held?.requested ?? round.maxResults,
        },
      },
      now,
    );
    return {
      roundId: round.id,
      status,
      found,
      ...(knownCount ? { known: knownCount } : {}),
      ...(credits ? { credits } : {}),
    };
  };

  const parsed = DiscoveryCriteriaSchema.safeParse(round.criteria);
  if (!parsed.success) return done("error");
  const criteria: DiscoveryCriteria = applyDiscoveryDefaults(parsed.data);
  actor.name = signalSourceName(criteria, actor.name);
  plan = planDiscoverySearch(criteria);

  // Every search runs on the platform's own intelligence, so every one is paid in credits, by the companies delivered.
  const spent = await reserveDiscoveryCredits(deps.credits, {
    spaceId: round.spaceId,
    // What the search may keep is what is held: only the companies delivered are charged in the end.
    requested: round.maxResults,
    criteria,
    userId: round.createdByUserId ?? undefined,
    botId: round.createdByBotId ?? undefined,
    runId: round.id,
    // The same run, asked for twice, is the same charge.
    source: `discovery:${round.id}:${now.toISOString()}`,
  });
  if (!spent.ok) return done("no_credits");
  if ("reservation" in spent) held = spent.reservation;
  const heldEntryId = held?.entryId ?? null;
  await repairReceitaReviewCandidates(deps.prisma, { spaceId: round.spaceId }).catch(() => 0);
  await requalifyOpenCandidates(deps.prisma, round.spaceId, { roundId: round.id }).catch(() => 0);

  /** What the platform's own paid services billed, by service, apart from the data service's lookups. */
  const providerMicros: Partial<Record<DataProvider, number>> = {};
  // Companies already in the workspace that this run found again: their rows now carry this run, so the chat shows them.
  const payableTarget = held?.requested ?? round.maxResults;
  const handed = new Set<string>();
  const keyOf = (company: FoundCompany) =>
    company.cnpj ?? `${company.name.toLowerCase()}|${company.domain ?? ""}`;
  let lastChange = 0;
  const changed = async (force = false) => {
    const at = Date.now();
    if (!force && at - lastChange < CHANGE_THROTTLE_MS) return;
    lastChange = at;
    await deps.onChange?.(round.spaceId);
  };

  const receitaMemo: ReceitaLookupMemo = { cnpj: new Map(), registry: new Map() };
  const SEARCH_ROUND_DEADLINE_MS = 55_000;
  const roundStarted = Date.now();
  const remainingMs = () => Math.max(0, SEARCH_ROUND_DEADLINE_MS - (Date.now() - roundStarted));

  const isUnconfirmed = (company: FoundCompany) => {
    const tier = company.profile?.match?.tier;
    return tier !== undefined && tier !== "high";
  };
  let unconfirmedAdded = 0;

  /**
   * Hands companies to the workspace as they come: verified ("high" or legacy) companies fill requested slots and bill
   * credits; active-CNPJ "medium" matches (e.g. "marca/produto") are stored as unconfirmed without billing credits.
   */
  const deliver = async (batch: FoundCompany[]): Promise<number> => {
    const fresh = batch.filter((company) => !handed.has(keyOf(company)));
    for (const company of fresh) handed.add(keyOf(company));
    const ordered = [
      ...fresh.filter((c) => !isUnconfirmed(c)),
      ...fresh.filter((c) => isUnconfirmed(c)),
    ].filter((company) => cascadePreRegistryReason(company, criteria) === null);
    const enriched =
      deps.cascade && criteria.country === "BR" && ordered.length > 0
        ? await enrichAll(ordered, {
            ...deps.cascade,
            memo: receitaMemo,
            onCost: (micros) => {
              cost += micros;
            },
          })
        : ordered;
    const fitting = enriched.filter((company) => fitsRegistry(company, criteria));
    confirmed += fitting.filter((c) => !isUnconfirmed(c)).length;
    let delivered = 0;
    const maxReview = Math.min(10, payableTarget);
    for (const company of fitting) {
      const cadastral = verifyDiscoveryRequirements(company, criteria).filter(isCadastralRequirement);
      if (failedReceitaBulkCuts(cadastral)) {
        rejected += 1;
        continue;
      }
      let next = company;
      if (deps.mapsRating && needsMapsRating(criteria, company.profile) && remainingMs() > 3_000) {
        try {
          const rated = await deps.mapsRating.verify(
            {
              name: company.name,
              city: company.city,
              state: company.state,
              domain: company.domain,
            },
            AbortSignal.timeout(Math.min(8_000, remainingMs())),
          );
          if (rated.rating !== undefined || rated.reviews !== undefined || rated.mapsUrl) {
            next = {
              ...company,
              profile: {
                ...(company.profile ?? {}),
                ...(rated.rating !== undefined ? { rating: rated.rating } : {}),
                ...(rated.reviews !== undefined ? { reviews: rated.reviews } : {}),
                ...(rated.mapsUrl ? { mapsUrl: rated.mapsUrl } : {}),
              },
            };
          }
        } catch {
          // Leave the rating unverified rather than failing the company.
        }
      }
      const notes = caveatsForCompany({
        estimatedAnnualRevenue: next.profile?.estimatedAnnualRevenue,
        reviews: next.profile?.reviews,
        openedAt: next.profile?.openedAt,
      });
      if (notes.length > 0) {
        next = {
          ...next,
          profile: {
            ...(next.profile ?? {}),
            caveats: mergeCaveats(next.profile?.caveats, notes),
          },
        };
      }
      const requirements = verifyDiscoveryRequirements(next, criteria);
      const unverifiedNotes = [
        ...caveatsForUnverifiedRequirements(requirements),
        ...(!next.cnpj ? [UNVERIFIED_CNPJ_CAVEAT] : []),
      ];
      if (unverifiedNotes.length > 0) {
        next = {
          ...next,
          profile: {
            ...(next.profile ?? {}),
            caveats: mergeCaveats(next.profile?.caveats, unverifiedNotes),
          },
        };
      }
      let bucket: ResultBucket = evaluateDiscoveryCondition({
        requirements,
        allSignalsRequired: criteria.allSignalsRequired === true,
      });
      const unconfirmed = isUnconfirmed(next) || isSizeUnconfirmed(next, criteria);
      if (unconfirmed && bucket === "qualified") bucket = "review";
      if (bucket === "rejected") {
        rejected += 1;
        continue;
      }
      const review = bucket === "review" || unconfirmed;
      if (!review && added + known >= payableTarget) continue;
      if (review && reviewAdded >= maxReview) continue;
      let persistableReview = review;
      const qualifiedProfile = sanitizeCandidateProfile({
        ...(next.profile ?? {}),
        ...(isSizeUnconfirmed(next, criteria) ? { sizeUnconfirmed: true } : {}),
        qualification: { bucket: review ? ("review" as const) : ("qualified" as const), requirements },
      });
      // Never charge a qualified slot unless the Receita confirmation will actually be stored.
      if (!persistableReview && !receitaMatchPersisted(qualifiedProfile, next.cnpj)) {
        persistableReview = true;
      }
      const storedProfile = sanitizeCandidateProfile({
        ...(qualifiedProfile ?? next.profile ?? {}),
        qualification: {
          bucket: persistableReview ? ("review" as const) : ("qualified" as const),
          requirements,
        },
      });
      const result = await addCandidate(
        deps.prisma,
        round.spaceId,
        candidateOf({ ...next, profile: storedProfile }, round),
        {
          source: "round",
          createdByBotId: round.createdByBotId,
          createdByUserId: round.createdByUserId,
        },
      );
      if ("error" in result) continue;
      if (result.result === "excluded" || result.result === "in_accounts" || result.result === "dismissed_recent") {
        skipped += 1;
        continue;
      }
      const storedOk = receitaMatchPersisted(
        sanitizeCandidateProfile(result.candidate?.profile) ?? storedProfile,
        next.cnpj ?? result.candidate?.legalIdentifier,
      );
      if (persistableReview || !storedOk) {
        if (result.result === "added") reviewAdded += 1;
        else continue;
      } else {
        if (result.result === "added") added += 1;
        else if (result.inRound) known += 1;
        else continue;
      }
      delivered += 1;
    }
    // Each company shows on the open screens as it is confirmed.
    if (delivered > 0) await changed();
    return added + known;
  };

  /** Writes what the run cost: on its charge when it held credits, and the Apify part on the month's tally. */
  const writeCost = async () => {
    if (heldEntryId && cost > 0) await deps.credits.recordCost(heldEntryId, BigInt(cost));
    for (const [name, micros] of Object.entries(providerMicros) as [DataProvider, number][]) {
      if (micros <= 0) continue;
      await deps.credits
        .recordProviderCost?.({
          organizationId: await deps.credits.organizationOf(round.spaceId),
          provider: name,
          costMicros: micros,
          source: `discovery:${round.id}:${now.toISOString()}:${name}`,
        })
        .catch(() => undefined);
      providerMicros[name] = 0;
    }
  };

  const organizationId = await deps.credits.organizationOf(round.spaceId);
  const { holdProviderCost } = deps.credits;
  const ceiling = holdProviderCost ? { organizationId, hold: holdProviderCost } : undefined;

  // Enforce per-round cost cap (default R$0.08/company, min R$0.50) and daily tenant cap (monthlyCap / 3).
  const roundCapCents =
    (round as { costCapBrlCents?: number | null }).costCapBrlCents ??
    Math.max(50, round.maxResults * 8);
  let maxSpendBrlMicros = roundCapCents * 10_000;
  const prismaRaw = deps.prisma as Partial<
    Pick<PrismaClient, "$queryRaw" | "deploymentSettings" | "platformCreditAccount">
  >;
  if (prismaRaw.$queryRaw) {
    const startOfDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const spentToday = await discoveryCostBrlMicrosSince(
      { $queryRaw: prismaRaw.$queryRaw },
      organizationId,
      startOfDay,
    ).catch(() => 0);
    const monthlyCapMicros =
      prismaRaw.deploymentSettings && prismaRaw.platformCreditAccount
        ? await providerCostCapBrlMicros(
            {
              deploymentSettings: prismaRaw.deploymentSettings,
              platformCreditAccount: prismaRaw.platformCreditAccount,
            },
            organizationId,
          ).catch(() => brlCentsToMicros(DEFAULT_PROVIDER_COST_CAP_BRL_CENTS))
        : brlCentsToMicros(DEFAULT_PROVIDER_COST_CAP_BRL_CENTS);
    const dailyCapMicros = Math.floor(monthlyCapMicros / 3);
    const remainingDaily = dailyCapMicros - spentToday;
    maxSpendBrlMicros = Math.max(0, Math.min(maxSpendBrlMicros, remainingDaily));
  }

  const searchOnce = (searchCriteria: DiscoveryCriteria) =>
    deps.provider.search(
      searchCriteria,
      payableTarget,
      (micros) => {
        cost += micros;
      },
      (seen) => {
        stats = seen;
        recordDiscoveryStats(funnel, actor, seen);
      },
      {
        spaceId: round.spaceId,
        roundId: round.id,
        target: payableTarget,
        deadlineMs: Math.max(1_000, remainingMs()),
        maxSpendBrlMicros,
        ...(ceiling ? { ceiling } : {}),
        onProviderCost: (provider, micros) => {
          cost += micros;
          // With a ceiling the source wrote the cost itself, as the call ended: it is not written twice.
          if (!ceiling) providerMicros[provider] = (providerMicros[provider] ?? 0) + micros;
        },
        onFound: deliver,
        onProgress: async (progress) => {
          await reportRoundProgress(deps.prisma, round.id, {
            returned: stats?.returned ?? 0,
            named: stats?.named ?? 0,
            inPlace: stats?.inPlace ?? 0,
            added,
            stage: progress.stage,
            place: progress.place.slice(0, 120),
          }).catch(() => undefined);
          await changed(true).catch(() => undefined);
        },
      },
    );

  const chosenSignals = signalsToSearch(criteria);
  let companies: Awaited<ReturnType<DiscoveryProvider["search"]>> = [];
  try {
    if (chosenSignals.length <= 1) {
      companies = await searchOnce(criteria);
    } else {
      const merged: Awaited<ReturnType<DiscoveryProvider["search"]>> = [];
      const seenKeys = new Set<string>();
      let lastError: unknown;
      for (const signal of chosenSignals) {
        if (added + known >= payableTarget) break;
        try {
          const batch = await searchOnce({ ...criteria, signal });
          lastError = undefined;
          for (const company of batch) {
            const key = keyOf(company);
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            merged.push(company);
          }
        } catch (error) {
          lastError = error;
        }
      }
      companies = merged;
      if (companies.length === 0 && handed.size === 0 && lastError) throw lastError;
    }
  } catch (error) {
    actor.status = isNotSetUp(error) ? "skipped" : "error";
    // What was already delivered is charged; the rest of the hold is given back.
    await writeCost();
    if (added > 0 || known > 0) return done("ok", added, known);
    if (error instanceof EnrichmentCallError && error.kind === "limit_reached")
      return done("limit");
    return done(isNotSetUp(error) ? "no_key" : "error");
  }

  actor.status = companies.length > 0 || handed.size > 0 ? "ok" : "empty";
  getLogger().info("discovery round searched", {
    roundId: round.id,
    returned: stats?.returned ?? 0,
    kept: companies.length,
    streamed: handed.size,
    left: JSON.stringify(stats?.left ?? {}),
  });
  if (companies.length === 0 && handed.size === 0) {
    await writeCost();
    return done("empty");
  }

  // What the search did not hand over as it went goes now.
  await deliver(companies);
  // How many passed the registry and place filters, so an empty run can say where companies were lost.
  if (stats) stats = { ...stats, confirmed };
  getLogger().info("discovery round confirmed", {
    roundId: round.id,
    handed: handed.size,
    confirmed,
    added,
    known,
  });
  await writeCost();
  if (added > 0 || known > 0) await changed(true);
  return done("ok", added, known);
}

/** How often the open screens are told of new companies while a run goes. */
const CHANGE_THROTTLE_MS = 1_500;

/** A found company as a candidate of the round's run. */
function candidateOf(company: FoundCompany, round: Round): Parameters<typeof addCandidate>[2] {
  return {
    name: company.name,
    ...(company.domain ? { domain: company.domain } : {}),
    ...(company.industry ? { segment: company.industry } : {}),
    ...(company.evidence ? { evidence: company.evidence } : {}),
    ...(company.description ? { description: company.description.slice(0, 1000) } : {}),
    ...(company.employees !== undefined ? { employees: company.employees } : {}),
    ...(company.taxRegime ? { taxRegime: company.taxRegime } : {}),
    reason: round.name,
    roundId: round.id,
    ...(company.cnpj ? { cnpj: company.cnpj } : {}),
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
            ...(() => {
              const loc = company.location ?? {};
              const norm = normalizePlace(
                loc.city ?? company.city,
                loc.state ?? company.state,
                loc.country ?? company.country,
              );
              return {
                ...(norm.city ? { city: norm.city } : {}),
                ...(norm.state ? { state: norm.state } : {}),
                ...(norm.country ? { country: norm.country } : {}),
              };
            })(),
          },
        }
      : {}),
  };
}

/**
 * Takes the rounds that are due (each held by a lease, so two instances never run the same one) and runs them side
 * by side: one workspace's round never waits for another's.
 */
export function createDiscoveryRunner(deps: DiscoveryRunnerDeps) {
  return async (): Promise<RoundRun[]> => {
    const now = (deps.now ?? (() => new Date()))();
    const due = await claimDueRounds(deps.prisma, now);
    const settled = await Promise.allSettled(due.map((round) => runRound(deps, round, now)));
    const runs: RoundRun[] = [];
    for (const [index, result] of settled.entries()) {
      const round = due[index];
      if (!round) continue;
      if (result.status === "fulfilled") {
        runs.push(result.value);
        continue;
      }
      // An unexpected failure still lets the round go, so it is tried again at its next time.
      await finishRound(deps.prisma, round, { status: "error", found: 0 }, now).catch(
        () => undefined,
      );
      runs.push({ roundId: round.id, status: "error", found: 0 });
    }
    return runs;
  };
}

/** Downgrades open rows under always-on trust rules only: staffing agencies to rejected, unconfirmed CNPJs to review. Never promotes. Never drops a persisted Receita match. */
export async function requalifyOpenCandidates(
  prisma: PrismaClient,
  spaceId: string,
  options: { roundId?: string } = {},
): Promise<number> {
  const rows = await prisma.discoveryCandidate.findMany({
    where: { spaceId, status: "new", ...(options.roundId ? { roundId: options.roundId } : {}) },
    select: {
      id: true,
      roundId: true,
      name: true,
      domain: true,
      legalIdentifier: true,
      location: true,
      profile: true,
    },
  });
  const criteriaByRound = await criteriaByRoundIds(
    prisma,
    rows.map((row) => (row as { roundId?: string }).roundId ?? ""),
  );
  let changed = 0;
  for (const row of rows) {
    const profile = sanitizeCandidateProfile(row.profile) ?? CandidateProfileSchema.safeParse(row.profile).data ?? {};
    const location = (row.location ?? {}) as { city?: string; state?: string; country?: string };
    const criteria = criteriaByRound.get((row as { roundId?: string }).roundId ?? "") ?? {};
    const requirements = verifyDiscoveryRequirements(
      {
        name: row.name,
        ...(row.legalIdentifier ? { cnpj: row.legalIdentifier } : {}),
        ...(row.domain ? { domain: row.domain } : {}),
        ...(location.city ? { city: location.city } : {}),
        ...(location.state ? { state: location.state } : {}),
        ...(location.country ? { country: location.country } : {}),
        profile,
      },
      criteria,
    );
    const receitaMatched = receitaMatchPersisted(profile, row.legalIdentifier);
    const storedReqs = profile.qualification?.requirements ?? requirements;
    const mergedReqs = requirements.length > 0 ? requirements : storedReqs;
    let next = bucketAfterReceitaConfirmation({
      requirements: mergedReqs,
      caveats: profile.caveats,
      receitaMatched,
    });
    const current = profile.qualification?.bucket ?? "qualified";
    // A charged Qualificada with a stored Receita match stays qualified only when every required filter is confirmed.
    if (
      current === "qualified" &&
      receitaMatched &&
      next !== "rejected" &&
      !hasUnverifiedRequiredFilter(mergedReqs, profile.caveats, { receitaMatched })
    ) {
      continue;
    }
    if (current === "rejected") continue;
    if (current === next) continue;
    const nextProfile = sanitizeCandidateProfile({
      ...profile,
      qualification: { bucket: next, requirements: mergedReqs },
    }) ?? { ...profile, qualification: { bucket: next, requirements: mergedReqs } };
    await prisma.discoveryCandidate.updateMany({
      where: { id: row.id, spaceId, status: "new" },
      data: { profile: nextProfile },
    });
    changed += 1;
  }
  return changed;
}
