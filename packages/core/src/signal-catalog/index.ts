import type { DiscoverySegment, DiscoverySegmentId } from "@althius/contracts";
import { resolveSegment, segmentForCnaes } from "@althius/contracts";
import { SIGNAL_ALIASES } from "./aliases.js";
import type { SignalCollector, SignalConnectorId, SignalSourceId } from "./collectors.js";
import {
  collectorOver,
  SIGNAL_COLLECTORS,
  SIGNAL_FALLBACK_SOURCES,
  SIGNAL_SOURCES,
  UNKNOWN_COLLECTOR,
} from "./collectors.js";
import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPE_DEFINITIONS } from "./data.js";
import {
  committeeRoleTitles,
  expandJobRoles,
  familyOfRole,
  jobTitleFitsPlan,
  jobTitleMatchesRoles,
  MAX_JOB_QUERY_ROLES,
  ROLE_FAMILY_IDS,
  ROLE_SENIORITIES,
  validJobRolePlan,
} from "./discovery-role-families.js";
import { checkRoleCnaePlausibility } from "./role-cnae-plausibility.js";
import type { SignalFamily, SignalKind, SignalNiche, SignalType, SignalUse } from "./types.js";
import {
  DISCOVERY_SEGMENT_SIGNALS,
  SEGMENT_SUGGESTIONS,
  SIGNAL_DISCOVERY_RECIPES,
  SIGNAL_USES,
} from "./uses.js";

export type {
  SignalAvailability,
  SignalCollector,
  SignalCollectorKind,
  SignalConnectorId,
  SignalSourceId,
} from "./collectors.js";
export {
  COMPANY_DATA_CHECK_PRICE_BRL,
  PAID_CHECK_COOLDOWN_DAYS,
  PAID_CHECKS_PER_RUN,
  PROBE_TEST_CREDITS,
  SIGNAL_COLLECTORS,
  SIGNAL_FALLBACK_SOURCES,
  SIGNAL_SOURCES,
} from "./collectors.js";
export type { JobRolePlan, RoleFamilyId, RoleSeniority } from "./discovery-role-families.js";
export type { RoleCnaeCheck, RoleCnaeInput, RoleCnaeStatus } from "./role-cnae-plausibility.js";
export type { SegmentSuggestions, SignalDiscoveryRecipe } from "./uses.js";
export type { SignalFamily, SignalKind, SignalNiche, SignalType, SignalUse };
export {
  checkRoleCnaePlausibility,
  committeeRoleTitles,
  DISCOVERY_SEGMENT_SIGNALS,
  expandJobRoles,
  familyOfRole,
  jobTitleFitsPlan,
  jobTitleMatchesRoles,
  MAX_JOB_QUERY_ROLES,
  ROLE_FAMILY_IDS,
  ROLE_SENIORITIES,
  SEGMENT_SUGGESTIONS,
  SIGNAL_ALIASES,
  SIGNAL_DISCOVERY_RECIPES,
  SIGNAL_FAMILIES,
  SIGNAL_NICHES,
  SIGNAL_USES,
  validJobRolePlan,
};

export const SIGNAL_TYPES: SignalType[] = SIGNAL_TYPE_DEFINITIONS.map((type) => ({
  ...type,
  // A signal missing from the table is followed only: the safe default, and a test names it.
  use: SIGNAL_USES[type.id] ?? "acompanhar",
}));

/** The signals worth watching on an account the workspace has. */
export function signalTypesToFollow(): SignalType[] {
  return SIGNAL_TYPES.filter((type) => type.use !== "descobrir");
}

/** A signal, or one kind of it, a search for new companies can look for today. */
export interface DiscoveryChoice {
  /** What the search saves: the id of the kind, or of the signal when it has none. */
  id: string;
  /** The signal's name, and the kind's when it has one. */
  name: string;
  signal: SignalType;
  kind?: SignalKind;
}

/** What a search for new companies can use today: marked for discovery and with a recipe to look for it. */
export function discoveryChoices(): DiscoveryChoice[] {
  return SIGNAL_TYPES.filter((type) => type.use !== "acompanhar").flatMap((type) => {
    const own = SIGNAL_DISCOVERY_RECIPES[type.id]
      ? [{ id: type.id, name: type.name, signal: type }]
      : [];
    const kinds = type.kinds
      .filter((kind) => SIGNAL_DISCOVERY_RECIPES[kind.id])
      .map((kind) => ({ id: kind.id, name: `${type.name}: ${kind.name}`, signal: type, kind }));
    return [...own, ...kinds];
  });
}

/** The signals that have something a search can look for. */
export function signalTypesToDiscover(): SignalType[] {
  return [...new Set(discoveryChoices().map((choice) => choice.signal))];
}

/** What a segment's prospecting suggests first: a signal (or one kind of it) with its name, and whether it runs yet. */
export interface SignalSuggestion {
  /** The id of the kind, or of the signal when it has none; resolves through `resolveSignal`. */
  id: string;
  /** The signal's name, and the kind's when it has one. */
  name: string;
  signal: SignalType;
  kind?: SignalKind;
  /** True when the signal is declared but not collectable yet (`soon`). */
  soon: boolean;
}

const SOON_SIGNAL_IDS = new Set(
  Object.entries(SIGNAL_COLLECTORS)
    .filter(([, collector]) => collector.availability === "soon")
    .map(([id]) => id),
);

function suggestionFor(id: string): SignalSuggestion | undefined {
  const found = resolveSignal(id);
  if (!found) return undefined;
  return {
    id,
    name: found.kind ? `${found.type.name}: ${found.kind.name}` : found.type.name,
    signal: found.type,
    kind: found.kind,
    soon: SOON_SIGNAL_IDS.has(found.type.id),
  };
}

function asSuggestion(choice: DiscoveryChoice): SignalSuggestion {
  return {
    id: choice.id,
    name: choice.name,
    signal: choice.signal,
    kind: choice.kind,
    soon: SOON_SIGNAL_IDS.has(choice.signal.id),
  };
}

/**
 * What a workspace that prospects a segment should look at first: the segment's signals in order, "soon" ones
 * included, then the rest a search can look for. A segment with no map keeps the generic list only.
 */
export function suggestedSignalsForSegment(
  segmentId: DiscoverySegmentId | undefined | null,
): SignalSuggestion[] {
  const map = segmentId ? SEGMENT_SUGGESTIONS[segmentId] : undefined;
  const rest = discoveryChoices().map(asSuggestion);
  if (!map) return rest;
  const first = map.signalIds.flatMap((id) => suggestionFor(id) ?? []);
  const picked = new Set(first.map((item) => item.id));
  return [...first, ...rest.filter((item) => !picked.has(item.id))];
}

/**
 * Only signals that can actually run in a Discovery search today, ordered for the selected segment or CNAE
 * activities. Guarantees no monitoring-only or unimplemented ("soon") signals appear in the Discovery filter list.
 */
export function discoverableSignalsForSegment(
  segmentId?: string | null,
  cnaes: readonly string[] = [],
): DiscoveryChoice[] {
  const choices = discoveryChoices();
  const byId = new Map(choices.map((choice) => [choice.id, choice]));
  const resolved = resolveSegment(segmentId) ?? segmentForCnaes(cnaes);
  const preferredIds = resolved ? (DISCOVERY_SEGMENT_SIGNALS[resolved.id] ?? []) : [];
  const first = preferredIds.flatMap((id) => {
    const choice = byId.get(id);
    return choice ? [choice] : [];
  });
  const seen = new Set(first.map((item) => item.id));
  return [...first, ...choices.filter((choice) => !seen.has(choice.id))];
}

export interface DiscoveryNicheGroup {
  recommended: SignalNiche[];
  other: SignalNiche[];
  inferredSegment?: DiscoverySegment;
}

/**
 * Orders and separates hiring role niches based on the chosen segment or CNAE codes so incompatible sector roles
 * (e.g. foreign-trade customs roles next to a law-firm CNAE) are never pushed upfront.
 */
export function nichesForDiscovery(
  segmentId?: string | null,
  cnaes: readonly string[] = [],
): DiscoveryNicheGroup {
  const resolved = resolveSegment(segmentId) ?? segmentForCnaes(cnaes);
  const activeDivisions = new Set<string>(
    cnaes
      .map((code) => code.replace(/\D/g, "").slice(0, 2))
      .filter((division) => division.length === 2),
  );
  if (activeDivisions.size === 0 && resolved) {
    for (const prefix of resolved.cnaes) {
      const div = prefix.slice(0, 2);
      if (div.length === 2) activeDivisions.add(div);
    }
  }
  if (!resolved && activeDivisions.size === 0) {
    return { recommended: [...SIGNAL_NICHES], other: [] };
  }
  const preferredIds = new Set<string>(resolved?.nicheIds ?? []);
  const matchesDivision = (niche: SignalNiche) =>
    Boolean(niche.cnaeDivisions?.some((div) => activeDivisions.has(div)));

  const matched: SignalNiche[] = [];
  const transversalFallback: SignalNiche[] = [];
  const incompatible: SignalNiche[] = [];

  for (const niche of SIGNAL_NICHES) {
    if (matchesDivision(niche)) {
      matched.push(niche);
    } else if (
      preferredIds.has(niche.id) &&
      (!niche.cnaeDivisions?.length || activeDivisions.size === 0)
    ) {
      matched.push(niche);
    } else if (niche.transversal) {
      transversalFallback.push(niche);
    } else {
      incompatible.push(niche);
    }
  }

  // Keep matched niches in sector-relevance order (explicit division/niche match first), then transversal depts
  const recommended =
    matched.length > 0
      ? [...matched, ...transversalFallback.filter((item) => !matched.includes(item))]
      : [...transversalFallback];
  const recommendedSet = new Set(recommended.map((niche) => niche.id));
  const other = [
    ...transversalFallback.filter((niche) => !recommendedSet.has(niche.id)),
    ...incompatible,
  ];
  return {
    recommended,
    other,
    ...(resolved ? { inferredSegment: resolved } : {}),
  };
}

export function signalTypesByFamily(familyId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.familyId === familyId);
}

export function signalTypesByNiche(nicheId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.nicheIds.includes(nicheId));
}

/** A signal and, when the id was a kind's, that kind. An id of the old catalog resolves through its alias. */
export function resolveSignal(id: string): { type: SignalType; kind?: SignalKind } | undefined {
  const direct = SIGNAL_TYPES.find((type) => type.id === id);
  if (direct) return { type: direct };
  for (const type of SIGNAL_TYPES) {
    const kind = type.kinds.find((item) => item.id === id);
    if (kind) return { type, kind };
  }
  const alias = SIGNAL_ALIASES[id];
  const type = alias && SIGNAL_TYPES.find((item) => item.id === alias.signal);
  if (!alias || !type) return undefined;
  const kind = alias.kind ? type.kinds.find((item) => item.id === alias.kind) : undefined;
  return kind ? { type, kind } : { type };
}

/** The signal an id belongs to: the signal itself, one of its kinds, or an id of the old catalog. */
export function findSignalType(id: string): SignalType | undefined {
  return resolveSignal(id)?.type;
}

/** The words that narrow a search to the kind an id names, if it names one. */
export function signalTopic(id: string): string | undefined {
  return resolveSignal(id)?.kind?.topic;
}

/**
 * How a signal is collected. A kind that reads fewer sources than its signal gets a collector over just those; a
 * signal the catalog does not know is searched for by the bot.
 */
export function signalCollector(typeId: string): SignalCollector {
  const found = resolveSignal(typeId);
  if (!found) return UNKNOWN_COLLECTOR;
  const base = SIGNAL_COLLECTORS[found.type.id] ?? UNKNOWN_COLLECTOR;
  const sources = found.kind?.sources;
  if (!sources) return base;
  // A kind that reads only the workspace's Apify cannot run without it.
  const viaApify = sources.every((source) => SIGNAL_SOURCES[source].via === "apify");
  return collectorOver(
    {
      kind: base.kind,
      requiredConnectors: viaApify ? ["apify"] : base.requiredConnectors,
      optionalConnectors: base.optionalConnectors,
    },
    sources,
    { availability: base.availability, requiresApproval: base.requiresApproval },
  );
}

/** The sources to try, in order, after a signal's own sources came back empty. */
export function signalFallbackSources(typeId: string): SignalSourceId[] {
  const found = resolveSignal(typeId);
  if (!found) return [];
  const own = new Set(signalCollector(typeId).sources);
  return (SIGNAL_FALLBACK_SOURCES[found.type.id] ?? []).filter((source) => !own.has(source));
}

/** Why a signal cannot be turned on for a workspace, or null when it can. */
export function signalActivationBlock(
  typeId: string,
  connected: ReadonlySet<SignalConnectorId>,
): { reason: "soon" } | { reason: "connector"; connector: SignalConnectorId } | null {
  const found = signalCollector(typeId);
  if (found.availability === "soon") return { reason: "soon" };
  const missing = found.requiredConnectors.find((connector) => !connected.has(connector));
  return missing ? { reason: "connector", connector: missing } : null;
}
