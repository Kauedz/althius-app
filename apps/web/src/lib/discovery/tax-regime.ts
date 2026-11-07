import type { TaxRegime } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";

/** The names of the tax regimes, as the person who buys reads them. */
export function useTaxRegimeLabel() {
  const { t } = useLingui();
  const labels: Record<TaxRegime, string> = {
    simples: t`Simples Nacional`,
    presumido: t`Lucro presumido`,
    real: t`Lucro real`,
  };
  return (regime: TaxRegime) => labels[regime];
}
