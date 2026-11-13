import { PLATFORM_CREDIT_VALUE_BRL, PLATFORM_MONTHLY_ALLOWANCE } from "./platform-credits.js";

/**
 * What the product's data services may cost it in a month, per workspace: a safety ceiling on the real money paid to
 * the services, apart from the credits a customer spends. The ceiling is shared by the services so none of them eats
 * the whole of it. Change a number here and nowhere else.
 */
export const DATA_PROVIDERS = ["kipflow", "treg", "apify"] as const;
export type DataProvider = (typeof DATA_PROVIDERS)[number];

/**
 * The most the services may cost the product for one workspace in one credit month, in reais: what the default
 * monthly allowance of credits stands for, so one number sets both.
 */
export const PROVIDER_MONTHLY_COST_CAP_BRL = Math.round(
  PLATFORM_MONTHLY_ALLOWANCE * PLATFORM_CREDIT_VALUE_BRL,
);

/** Reais per US dollar, to turn what the services bill in dollars into the ceiling. */
export const BRL_PER_USD = 5.5;

/** The most one service may take of the ceiling: no service eats it all, and one can run on when the other is spent. */
export const PROVIDER_SHARE_OF_CAP = 0.6;

const MICROS_PER_USD = 1_000_000;

/** A cost billed in reais, in the millionths of a US dollar the cost ledger keeps. */
export function brlToCostMicros(reais: number): number {
  return Math.max(0, Math.round((reais / BRL_PER_USD) * MICROS_PER_USD));
}

/**
 * The ceiling of a workspace whose monthly allowance is its own, in millionths of a US dollar: what the allowance stands
 * for in reais. A workspace on a bigger plan is not stopped at the default one.
 */
export function costCapMicrosForAllowance(allowanceCredits: number): number {
  return brlToCostMicros(Math.max(0, allowanceCredits) * PLATFORM_CREDIT_VALUE_BRL);
}

/** The ceiling in millionths of a US dollar. */
export const PROVIDER_MONTHLY_COST_CAP_MICROS = brlToCostMicros(PROVIDER_MONTHLY_COST_CAP_BRL);

export type ProviderCostSums = Partial<Record<DataProvider, number>>;

/**
 * Whether a service may still be called, given what each one cost the workspace so far this month. `capMicros` is the
 * workspace's own ceiling when its allowance is not the default one.
 */
export function providerHasBudget(
  spent: ProviderCostSums,
  provider: DataProvider,
  capMicros: number = PROVIDER_MONTHLY_COST_CAP_MICROS,
): boolean {
  const total = DATA_PROVIDERS.reduce((sum, name) => sum + (spent[name] ?? 0), 0);
  if (total >= capMicros) return false;
  return (spent[provider] ?? 0) < Math.round(capMicros * PROVIDER_SHARE_OF_CAP);
}
