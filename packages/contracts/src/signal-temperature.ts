import type { AccountHeat } from "./account-heat.js";

/**
 * How hot a signal is, in the words of the brand manual (v2.0, cap. 08): hot is always signal
 * pink, warm is always signal orange, cold is always mist — never green/amber/red, never a
 * thermometer. The colour is the state, and the number of signals captured always sits beside it.
 */
export type SignalTemperature = "hot" | "warm" | "cold";

/** From this signal score the account counts as hot: the gauge's old strong threshold. */
export const HOT_SIGNAL_SCORE = 60;
/** From this signal score the account counts as warm: the gauge's old warning threshold. */
export const WARM_SIGNAL_SCORE = 25;

/**
 * The temperature of a 0–100 signal score, with the same thresholds the gauge used before it
 * knew temperature (60/25): hot from 60, warm from 25, cold below that.
 */
export function temperatureForSignalScore(score: number): SignalTemperature {
  if (score >= HOT_SIGNAL_SCORE) return "hot";
  if (score >= WARM_SIGNAL_SCORE) return "warm";
  return "cold";
}

/**
 * The temperature of an account-heat score (1–3, or null while there is nothing to judge): 3 is
 * hot, 2 is warm, 1 or null is cold. The heat score itself never says "cold" or "hot" in words;
 * this is where the words live.
 */
export function temperatureForHeatScore(
  score: AccountHeat["score"] | null | undefined,
): SignalTemperature {
  if (score === 3) return "hot";
  if (score === 2) return "warm";
  return "cold";
}
