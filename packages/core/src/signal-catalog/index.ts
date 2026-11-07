import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPE_DEFINITIONS } from "./data.js";
import type { SignalFamily, SignalNiche, SignalType, SignalUse } from "./types.js";
import { SIGNAL_DISCOVERY_RECIPES, SIGNAL_USES } from "./uses.js";

export type {
  SignalAvailability,
  SignalCollector,
  SignalCollectorKind,
  SignalConnectorId,
  SignalSourceId,
} from "./collectors.js";
export {
  PROBE_TEST_CREDITS,
  SIGNAL_COLLECTORS,
  SIGNAL_SOURCES,
  signalActivationBlock,
  signalCollector,
} from "./collectors.js";
export type { SignalDiscoveryRecipe } from "./uses.js";
export type { SignalFamily, SignalNiche, SignalType, SignalUse };
export { SIGNAL_DISCOVERY_RECIPES, SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_USES };

export const SIGNAL_TYPES: SignalType[] = SIGNAL_TYPE_DEFINITIONS.map((type) => ({
  ...type,
  // A signal missing from the table is followed only: the safe default, and a test names it.
  use: SIGNAL_USES[type.id] ?? "acompanhar",
}));

/** The signals worth watching on an account the workspace has. */
export function signalTypesToFollow(): SignalType[] {
  return SIGNAL_TYPES.filter((type) => type.use !== "descobrir");
}

/** The signals a search for new companies can use today: marked for discovery and with a recipe to look for it. */
export function signalTypesToDiscover(): SignalType[] {
  return SIGNAL_TYPES.filter(
    (type) => type.use !== "acompanhar" && SIGNAL_DISCOVERY_RECIPES[type.id] !== undefined,
  );
}

export function signalTypesByFamily(familyId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.familyId === familyId);
}

export function signalTypesByNiche(nicheId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.nicheIds.includes(nicheId));
}

export function findSignalType(id: string): SignalType | undefined {
  return SIGNAL_TYPES.find((type: SignalType) => type.id === id);
}
