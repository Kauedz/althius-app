/**
 * What the product's data services may cost it in a month, per workspace: a safety ceiling on the real money paid to
 * the services, apart from the credits a customer spends. The ceiling is shared by the services so none of them eats
 * the whole of it. Change a number here and nowhere else.
 */
export const DATA_PROVIDERS = ["treg", "apify"] as const;
export type DataProvider = (typeof DATA_PROVIDERS)[number];

/** The most the services may cost the product for one workspace in one credit month, in reais. */
export const PROVIDER_MONTHLY_COST_CAP_BRL = 30;

/** Reais per US dollar, to turn what the services bill in dollars into the ceiling. */
export const BRL_PER_USD = 5.5;

/** The most one service may take of the ceiling: no service eats it all, and one can run on when the other is spent. */
export const PROVIDER_SHARE_OF_CAP = 0.6;

const MICROS_PER_USD = 1_000_000;

/** The ceiling in millionths of a US dollar. */
export const PROVIDER_MONTHLY_COST_CAP_MICROS = Math.round(
  (PROVIDER_MONTHLY_COST_CAP_BRL / BRL_PER_USD) * MICROS_PER_USD,
);

export type ProviderCostSums = Partial<Record<DataProvider, number>>;

/** Whether a service may still be called, given what each one cost the workspace so far this month. */
export function providerHasBudget(spent: ProviderCostSums, provider: DataProvider): boolean {
  const total = DATA_PROVIDERS.reduce((sum, name) => sum + (spent[name] ?? 0), 0);
  if (total >= PROVIDER_MONTHLY_COST_CAP_MICROS) return false;
  return (
    (spent[provider] ?? 0) < Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS * PROVIDER_SHARE_OF_CAP)
  );
}
