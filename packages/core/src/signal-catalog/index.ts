import { SIGNAL_ALIASES } from "./aliases.js";
import type { SignalCollector, SignalConnectorId } from "./collectors.js";
import {
  collectorOver,
  SIGNAL_COLLECTORS,
  SIGNAL_SOURCES,
  UNKNOWN_COLLECTOR,
} from "./collectors.js";
import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPE_DEFINITIONS } from "./data.js";
import type { SignalFamily, SignalKind, SignalNiche, SignalType, SignalUse } from "./types.js";
import { SIGNAL_DISCOVERY_RECIPES, SIGNAL_USES } from "./uses.js";

export type {
  SignalAvailability,
  SignalCollector,
  SignalCollectorKind,
  SignalConnectorId,
  SignalSourceId,
} from "./collectors.js";
export { PROBE_TEST_CREDITS, SIGNAL_COLLECTORS, SIGNAL_SOURCES } from "./collectors.js";
export type { SignalDiscoveryRecipe } from "./uses.js";
export type { SignalFamily, SignalKind, SignalNiche, SignalType, SignalUse };
export { SIGNAL_ALIASES, SIGNAL_DISCOVERY_RECIPES, SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_USES };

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
