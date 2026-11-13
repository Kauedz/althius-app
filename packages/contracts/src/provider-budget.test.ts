import { afterEach, describe, expect, it } from "vitest";
import {
  brlCentsToMicros,
  brlToCostMicros,
  costMicrosToBrlMicros,
  currentBrlPerUsd,
  DEFAULT_BRL_PER_USD,
  DEFAULT_PROVIDER_COST_CAP_BRL_CENTS,
  fitsUnderCap,
  PROVIDER_CALL_ESTIMATE_BRL,
  providerCallEstimateMicros,
  providerCostTotal,
  setBrlPerUsd,
} from "./provider-budget.js";

afterEach(() => setBrlPerUsd(DEFAULT_BRL_PER_USD));

describe("the cost ceiling", () => {
  it("is R$ 100 by default, counted in reais", () => {
    expect(DEFAULT_PROVIDER_COST_CAP_BRL_CENTS).toBe(10_000);
    expect(brlCentsToMicros(DEFAULT_PROVIDER_COST_CAP_BRL_CENTS)).toBe(100_000_000);
  });

  it("converts at the rate the operator keeps, and ignores one that is not a positive number", () => {
    expect(currentBrlPerUsd()).toBe(5.5);
    expect(brlToCostMicros(5.5)).toBe(1_000_000);
    setBrlPerUsd(6);
    expect(brlToCostMicros(6)).toBe(1_000_000);
    expect(costMicrosToBrlMicros(1_000_000)).toBe(6_000_000);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) setBrlPerUsd(bad);
    expect(currentBrlPerUsd()).toBe(6);
  });

  it("never turns a negative cost into a credit", () => {
    expect(brlToCostMicros(-1)).toBe(0);
    expect(costMicrosToBrlMicros(-5)).toBe(0);
    expect(brlCentsToMicros(-3)).toBe(0);
  });

  it("sums every service into one total, with no share kept for any of them", () => {
    expect(providerCostTotal({})).toBe(0);
    expect(providerCostTotal({ kipflow: 10, treg: 20, apify: 30 })).toBe(60);
  });

  it("lets a call in only while it still fits under the ceiling", () => {
    expect(fitsUnderCap(99_000_000, 1_000_000, 100_000_000)).toBe(true);
    expect(fitsUnderCap(99_000_001, 1_000_000, 100_000_000)).toBe(false);
    expect(fitsUnderCap(100_000_000, 0, 100_000_000)).toBe(true);
  });

  it("keeps an estimate for every service", () => {
    for (const provider of ["kipflow", "treg", "apify"] as const) {
      expect(providerCallEstimateMicros(provider)).toBe(
        brlToCostMicros(PROVIDER_CALL_ESTIMATE_BRL[provider]),
      );
      expect(providerCallEstimateMicros(provider)).toBeGreaterThan(0);
    }
  });
});
