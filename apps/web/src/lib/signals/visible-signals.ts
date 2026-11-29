import type { SignalType } from "@althius/core/signal-catalog";
import { signalTypesToFollow } from "@althius/core/signal-catalog";

/** Signals the product keeps but does not show for now: the hidden-customer test and the Instagram engagement. */
const HIDDEN_SIGNAL_IDS: ReadonlySet<string> = new Set(["lead-oculto", "engajou-instagram"]);

export const isHiddenSignal = (type: Pick<SignalType, "id">) => HIDDEN_SIGNAL_IDS.has(type.id);

/** The signals a person can pick on the screens: the catalog's, without the hidden ones. */
export function visibleSignalTypes(): SignalType[] {
  return signalTypesToFollow().filter((type) => !isHiddenSignal(type));
}

/** The signals set aside, so the runs already made for them stay out of the lists as well. */
export function hiddenSignalTypes(): SignalType[] {
  return signalTypesToFollow().filter(isHiddenSignal);
}
