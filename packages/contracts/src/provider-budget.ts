/**
 * What the product's paid data services may cost it, per workspace and credit month: a ceiling on the real money paid
 * to the services, apart from the credits a customer spends. It is counted in reais, the money the operator pays in, at
 * a rate the operator keeps for what the services bill in dollars. Change a number here and nowhere else.
 */
export const DATA_PROVIDERS = ["kipflow", "treg", "apify"] as const;
export type DataProvider = (typeof DATA_PROVIDERS)[number];

/** Reais per US dollar until the operator sets one. */
export const DEFAULT_BRL_PER_USD = 5.5;

/** The most the services may cost one workspace in a credit month, in centavos, until the operator sets another. */
export const DEFAULT_PROVIDER_COST_CAP_BRL_CENTS = 10_000;

const MICROS_PER_UNIT = 1_000_000;
const BRL_MICROS_PER_CENT = 10_000;

let brlPerUsdNow = DEFAULT_BRL_PER_USD;

/**
 * The rate in force in this process. The API sets it from what the operator saved and refreshes it, so every cost the
 * services report is turned into reais at the rate of the moment. A value that is not a positive number is ignored.
 */
export function setBrlPerUsd(rate: number): void {
  if (Number.isFinite(rate) && rate > 0) brlPerUsdNow = rate;
}

export function currentBrlPerUsd(): number {
  return brlPerUsdNow;
}

/** A cost billed in reais, in the millionths of a US dollar the services' reports are kept in. */
export function brlToCostMicros(reais: number, perUsd: number = brlPerUsdNow): number {
  return Math.max(0, Math.round((reais / perUsd) * MICROS_PER_UNIT));
}

/** A cost in millionths of a US dollar, in millionths of a real at the rate given. */
export function costMicrosToBrlMicros(costMicros: number, perUsd: number = brlPerUsdNow): number {
  return Math.max(0, Math.round(costMicros * perUsd));
}

/** A ceiling in centavos, in millionths of a real. */
export function brlCentsToMicros(cents: number): number {
  return Math.max(0, Math.round(cents)) * BRL_MICROS_PER_CENT;
}

/** Millionths of a real, in reais. */
export function brlMicrosToReais(micros: number): number {
  return micros / MICROS_PER_UNIT;
}

/** What each service cost, in millionths of a real. */
export type ProviderCostSums = Partial<Record<DataProvider, number>>;

export function providerCostTotal(sums: ProviderCostSums): number {
  return DATA_PROVIDERS.reduce((sum, name) => sum + (sums[name] ?? 0), 0);
}

/**
 * What a call is expected to cost at most, in reais, to keep room for it under the ceiling while it runs. It is
 * replaced by the real cost when the call ends, so a high number only holds room for a moment. A service that reports
 * what it will bill before the call (the company data's page price) gives its own number instead.
 */
export const PROVIDER_CALL_ESTIMATE_BRL: Record<DataProvider, number> = {
  kipflow: 0.8,
  treg: 0.1,
  apify: 0.5,
};

/** The room a call needs, in millionths of a US dollar like the cost the services report. */
export function providerCallEstimateMicros(provider: DataProvider): number {
  return brlToCostMicros(PROVIDER_CALL_ESTIMATE_BRL[provider]);
}

/** How long a hold keeps its room if the call that made it never ends (a crash), in milliseconds. */
export const PROVIDER_HOLD_TTL_MS = 10 * 60 * 1000;

/** Whether `estimate` more still fits under the ceiling, all in millionths of a real. */
export function fitsUnderCap(spentAndHeld: number, estimate: number, cap: number): boolean {
  return spentAndHeld + estimate <= cap;
}
