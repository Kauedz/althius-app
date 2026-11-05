import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES } from "./data.js";
import type { SignalFamily, SignalNiche, SignalType } from "./types.js";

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
export type { SignalFamily, SignalNiche, SignalType };
export { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES };

export function signalTypesByFamily(familyId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.familyId === familyId);
}

export function signalTypesByNiche(nicheId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type: SignalType) => type.nicheIds.includes(nicheId));
}

export function findSignalType(id: string): SignalType | undefined {
  return SIGNAL_TYPES.find((type: SignalType) => type.id === id);
}
