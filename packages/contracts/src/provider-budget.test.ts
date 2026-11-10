import { describe, expect, it } from "vitest";
import {
  BRL_PER_USD,
  PROVIDER_MONTHLY_COST_CAP_BRL,
  PROVIDER_MONTHLY_COST_CAP_MICROS,
  PROVIDER_SHARE_OF_CAP,
  providerHasBudget,
} from "./provider-budget.js";

const share = Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS * PROVIDER_SHARE_OF_CAP);

describe("the monthly cost ceiling of the data services", () => {
  it("is the reais ceiling in millionths of a dollar", () => {
    expect(PROVIDER_MONTHLY_COST_CAP_MICROS).toBe(
      Math.round((PROVIDER_MONTHLY_COST_CAP_BRL / BRL_PER_USD) * 1_000_000),
    );
  });

  it("lets every service run on a fresh month", () => {
    expect(providerHasBudget({}, "treg")).toBe(true);
    expect(providerHasBudget({}, "apify")).toBe(true);
  });

  it("stops a service at its share even when the other has spent nothing", () => {
    expect(providerHasBudget({ apify: share - 1 }, "apify")).toBe(true);
    expect(providerHasBudget({ apify: share }, "apify")).toBe(false);
    expect(providerHasBudget({ apify: share }, "treg")).toBe(true);
  });

  it("lets one service run past half while the whole ceiling is not reached", () => {
    const half = Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS / 2);
    expect(providerHasBudget({ treg: half + 1, apify: 100 }, "treg")).toBe(true);
  });

  it("stops every service once the two together reach the ceiling", () => {
    const spent = {
      treg: share - 1,
      apify: PROVIDER_MONTHLY_COST_CAP_MICROS - share + 1,
    };
    expect(providerHasBudget(spent, "treg")).toBe(false);
    expect(providerHasBudget(spent, "apify")).toBe(false);
  });
});
