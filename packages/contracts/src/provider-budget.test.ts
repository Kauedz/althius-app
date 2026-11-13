import { describe, expect, it } from "vitest";
import { PLATFORM_CREDIT_VALUE_BRL, PLATFORM_MONTHLY_ALLOWANCE } from "./platform-credits.js";
import {
  BRL_PER_USD,
  brlToCostMicros,
  costCapMicrosForAllowance,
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

  it("is what the default monthly allowance of credits stands for: R$ 100 for 1000 credits", () => {
    expect(PROVIDER_MONTHLY_COST_CAP_BRL).toBe(100);
    expect(PROVIDER_MONTHLY_COST_CAP_BRL).toBe(
      Math.round(PLATFORM_MONTHLY_ALLOWANCE * PLATFORM_CREDIT_VALUE_BRL),
    );
  });

  it("turns a cost billed in reais into the millionths of a dollar the ledger keeps", () => {
    expect(brlToCostMicros(BRL_PER_USD)).toBe(1_000_000);
    expect(brlToCostMicros(0.13)).toBe(Math.round((0.13 / BRL_PER_USD) * 1_000_000));
    expect(brlToCostMicros(-1)).toBe(0);
  });

  it("lets every service run on a fresh month", () => {
    expect(providerHasBudget({}, "kipflow")).toBe(true);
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

  it("counts every service toward the ceiling, the Brazilian one included", () => {
    const third = Math.round(PROVIDER_MONTHLY_COST_CAP_MICROS / 3) + 1;
    const spent = { kipflow: third, treg: third, apify: third };
    expect(providerHasBudget(spent, "kipflow")).toBe(false);
    expect(providerHasBudget({ kipflow: share }, "kipflow")).toBe(false);
    expect(providerHasBudget({ kipflow: share }, "treg")).toBe(true);
  });

  it("stops every service once the two together reach the ceiling", () => {
    const spent = {
      treg: share - 1,
      apify: PROVIDER_MONTHLY_COST_CAP_MICROS - share + 1,
    };
    expect(providerHasBudget(spent, "treg")).toBe(false);
    expect(providerHasBudget(spent, "apify")).toBe(false);
  });

  it("follows the allowance of a workspace that has its own: 1000 credits is the default ceiling", () => {
    expect(costCapMicrosForAllowance(1000)).toBe(PROVIDER_MONTHLY_COST_CAP_MICROS);
    expect(
      Math.abs(costCapMicrosForAllowance(5000) - 5 * PROVIDER_MONTHLY_COST_CAP_MICROS),
    ).toBeLessThanOrEqual(5);
    expect(costCapMicrosForAllowance(-1)).toBe(0);
  });

  it("stops at the ceiling it is given, and the share of it, and not at the default one", () => {
    const big = 5 * PROVIDER_MONTHLY_COST_CAP_MICROS;
    // More than the default ceiling spent, but far from a bigger one: the service still runs.
    expect(providerHasBudget({ kipflow: PROVIDER_MONTHLY_COST_CAP_MICROS }, "kipflow")).toBe(false);
    expect(providerHasBudget({ kipflow: PROVIDER_MONTHLY_COST_CAP_MICROS }, "kipflow", big)).toBe(
      true,
    );
    expect(
      providerHasBudget({ kipflow: Math.round(big * PROVIDER_SHARE_OF_CAP) }, "kipflow", big),
    ).toBe(false);
    expect(providerHasBudget({ treg: big }, "kipflow", big)).toBe(false);
  });
});
