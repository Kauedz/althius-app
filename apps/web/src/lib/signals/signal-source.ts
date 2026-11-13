import type { SignalDiscoveryRecipe } from "@althius/core/signal-catalog";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import { useLingui } from "@lingui/react/macro";

/** Where a prospecting signal is looked for, in the reader's words. */
export function useSignalSourceLabel() {
  const { t } = useLingui();
  return (source: SignalDiscoveryRecipe["source"]) =>
    source === "jobs"
      ? t`Job postings`
      : source === "registry"
        ? t`Federal Revenue data`
        : source === "tenders"
          ? t`Public contracts (PNCP)`
          : source === "ads"
            ? t`Meta (Facebook and Instagram)`
            : source === "fleet"
              ? t`Vehicle registry`
              : source === "ecommerce"
                ? t`Online stores`
                : t`BNDES financing`;
}

/** The recipe of a prospecting signal, if it has one. */
export const recipeOf = (signal: string) => (signal ? SIGNAL_DISCOVERY_RECIPES[signal] : undefined);
