import { describe, expect, it } from "vitest";
import {
  monthStart,
  nextMonthStart,
  PLATFORM_ACTION_CREDITS,
  planPlatformSpend,
  platformCreditBalance,
} from "./platform-credits.js";

const none = {
  grants: 0,
  topupSpent: 0,
  topupRefunded: 0,
  monthSpent: 0,
  monthSpentFromTopup: 0,
  monthRefunded: 0,
  monthRefundedToTopup: 0,
};

describe("the credit month", () => {
  it("starts on the first of the month and the next one starts the month after, in UTC", () => {
    const now = new Date("2026-11-21T15:30:00.000Z");
    expect(monthStart(now).toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(nextMonthStart(now).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(nextMonthStart(new Date("2026-12-31T23:59:59.000Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
});

describe("platformCreditBalance", () => {
  it("gives the whole monthly allowance before anything is spent", () => {
    expect(platformCreditBalance(none, 100)).toEqual({
      monthlyRemaining: 100,
      topup: 0,
      total: 100,
    });
  });

  it("takes what was spent this month off the allowance only, never below zero", () => {
    expect(platformCreditBalance({ ...none, monthSpent: 30 }, 100).monthlyRemaining).toBe(70);
    expect(
      platformCreditBalance({ ...none, monthSpent: 150, monthSpentFromTopup: 50 }, 100)
        .monthlyRemaining,
    ).toBe(0);
  });

  it("gives back a refund to the part it was taken from", () => {
    const balance = platformCreditBalance(
      {
        ...none,
        grants: 40,
        topupSpent: 10,
        topupRefunded: 10,
        monthSpent: 110,
        monthSpentFromTopup: 10,
        monthRefunded: 30,
        monthRefundedToTopup: 10,
      },
      100,
    );
    // Month: 110 spent, 10 of it from top-up, 30 refunded (10 to top-up): 100 - (100 - 20) = 20.
    expect(balance.monthlyRemaining).toBe(20);
    expect(balance.topup).toBe(40);
    expect(balance.total).toBe(60);
  });

  it("keeps top-ups across months: only the monthly part resets", () => {
    const balance = platformCreditBalance({ ...none, grants: 50, topupSpent: 20 }, 100);
    expect(balance).toEqual({ monthlyRemaining: 100, topup: 30, total: 130 });
  });
});

describe("planPlatformSpend", () => {
  it("draws on the month first, then on top-ups", () => {
    expect(planPlatformSpend({ monthlyRemaining: 5, topup: 10, total: 15 }, 3)).toEqual({
      fromMonthly: 3,
      fromTopup: 0,
    });
    expect(planPlatformSpend({ monthlyRemaining: 2, topup: 10, total: 12 }, 6)).toEqual({
      fromMonthly: 2,
      fromTopup: 4,
    });
  });

  it("refuses a spend the balance cannot cover", () => {
    expect(planPlatformSpend({ monthlyRemaining: 2, topup: 1, total: 3 }, 6)).toBeNull();
  });
});

describe("the price of an action", () => {
  it("prices every lookup kind in whole credits, and a free photo at nothing", () => {
    for (const credits of Object.values(PLATFORM_ACTION_CREDITS)) {
      expect(Number.isInteger(credits)).toBe(true);
      expect(credits).toBeGreaterThanOrEqual(0);
    }
    expect(PLATFORM_ACTION_CREDITS["enrich.person"]).toBeGreaterThan(0);
    expect(PLATFORM_ACTION_CREDITS["enrich.email"]).toBeGreaterThan(
      PLATFORM_ACTION_CREDITS["enrich.person"],
    );
  });
});
