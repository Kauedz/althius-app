import { describe, expect, it } from "vitest";
import {
  COMMITTEE_MEMBER_CREDITS,
  COMMITTEE_MEMBER_MAX_CREDITS,
  committeeCreditsCeiling,
  committeeMemberCredits,
  creditsForCostBrl,
  DISCOVERY_CREDITS_PER_COMPANY,
  DISCOVERY_CREDITS_PER_COMPANY_PAID,
  discoveryCredits,
  discoveryCreditsPerCompany,
  monthStart,
  nextMonthStart,
  PLATFORM_ACTION_CREDITS,
  planPlatformSpend,
  platformCreditBalance,
  SPEND_WITHOUT_CARD_MAX_CREDITS,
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
  it("starts at midnight of the first of the month in Brasília, and the next one a month later", () => {
    const now = new Date("2026-11-21T15:30:00.000Z");
    expect(monthStart(now).toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(nextMonthStart(now).toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("counts a purchase at 22:00 on October 31 in Brasília as October", () => {
    const lateOctober = new Date("2026-11-01T01:00:00.000Z");
    expect(monthStart(lateOctober).toISOString()).toBe("2026-10-01T03:00:00.000Z");
    expect(nextMonthStart(lateOctober).toISOString()).toBe("2026-11-01T03:00:00.000Z");
  });

  it("counts a purchase at 00:30 on November 1 in Brasília as November", () => {
    const earlyNovember = new Date("2026-11-01T03:30:00.000Z");
    expect(monthStart(earlyNovember).toISOString()).toBe("2026-11-01T03:00:00.000Z");
  });

  it("turns the year at midnight in Brasília", () => {
    expect(nextMonthStart(new Date("2026-12-31T23:00:00.000Z")).toISOString()).toBe(
      "2027-01-01T03:00:00.000Z",
    );
    expect(monthStart(new Date("2027-01-01T02:00:00.000Z")).toISOString()).toBe(
      "2026-12-01T03:00:00.000Z",
    );
  });

  it("follows the zone's own rules instead of a fixed offset, so daylight saving would not break it", () => {
    // Brazil used summer time until 2019: in January the offset was -02:00.
    expect(monthStart(new Date("2019-01-15T12:00:00.000Z")).toISOString()).toBe(
      "2019-01-01T02:00:00.000Z",
    );
    expect(nextMonthStart(new Date("2019-01-15T12:00:00.000Z")).toISOString()).toBe(
      "2019-02-01T02:00:00.000Z",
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

  it("never offers more than the allowance, even if refunds outnumber the month's spends", () => {
    const balance = platformCreditBalance({ ...none, monthSpent: 3, monthRefunded: 8 }, 100);
    expect(balance.monthlyRemaining).toBe(100);
    expect(balance.total).toBe(100);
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

  it("prices a person found for a buying committee by what was found, up to the ceiling", () => {
    // The profile is what costs (a manager or director found by LinkedIn), the e-mail and the phone are small.
    expect(COMMITTEE_MEMBER_CREDITS).toEqual({ profile: 5, email: 2, phone: 2 });
    expect(committeeMemberCredits({})).toBe(5);
    expect(committeeMemberCredits({ email: true })).toBe(7);
    expect(committeeMemberCredits({ email: true, phone: true })).toBe(9);
    expect(committeeMemberCredits({ email: true, phone: true })).toBe(COMMITTEE_MEMBER_MAX_CREDITS);
    expect(committeeCreditsCeiling(3)).toBe(27);
    expect(PLATFORM_ACTION_CREDITS["enrich.committee_member"]).toBe(COMMITTEE_MEMBER_MAX_CREDITS);
    expect(PLATFORM_ACTION_CREDITS["enrich.person"]).toBe(2);
    expect(PLATFORM_ACTION_CREDITS["enrich.company"]).toBe(2);
    expect(PLATFORM_ACTION_CREDITS["enrich.email"]).toBe(3);
    expect(PLATFORM_ACTION_CREDITS["signal.probe"]).toBe(3);
    expect(PLATFORM_ACTION_CREDITS["signal.source"]).toBe(0);
  });

  describe("what a company costs by what the search asks", () => {
    it("is one credit for what the Federal Revenue's data answers for free, and two for what a paid source answers", () => {
      expect(DISCOVERY_CREDITS_PER_COMPANY_PAID).toBe(2);
      // Registry filters only: free.
      expect(discoveryCreditsPerCompany({ cnaes: ["4120400"] })).toBe(1);
      expect(discoveryCreditsPerCompany({ cnaes: ["4120400"], taxRegimes: ["simples"] })).toBe(1);
      expect(discoveryCreditsPerCompany(undefined)).toBe(1);
      expect(discoveryCreditsPerCompany({})).toBe(1);
      // A site, the group's head count, taxation beyond Simples, a map rating or reviews: paid.
      for (const asked of [
        { cnaes: ["4120400"], hasWebsite: true },
        { cnaes: ["4120400"], employeesMin: 20 },
        { cnaes: ["4120400"], employeesMax: 99 },
        { cnaes: ["4120400"], taxRegimes: ["real"] },
        { cnaes: ["4120400"], taxRegimes: ["simples", "presumido"] },
        { cnaes: ["4120400"], minRating: 4 },
        { cnaes: ["4120400"], minReviews: 10 },
      ]) {
        expect(discoveryCreditsPerCompany(asked), JSON.stringify(asked)).toBe(2);
      }
      // Asking for no site is not asking for one.
      expect(discoveryCreditsPerCompany({ cnaes: ["4120400"], hasWebsite: false })).toBe(1);
    });

    it("is two for a search told only in words, which the map answers, and one when an activity, a segment or a source is chosen", () => {
      expect(discoveryCreditsPerCompany({ query: "transportadoras de carga" })).toBe(2);
      expect(discoveryCreditsPerCompany({ industry: "Logística" })).toBe(2);
      expect(discoveryCreditsPerCompany({ query: "transportadoras", cnaes: ["4930201"] })).toBe(1);
      expect(discoveryCreditsPerCompany({ query: "transportadoras", segment: "logistics" })).toBe(
        1,
      );
      expect(discoveryCreditsPerCompany({ query: "transportadoras", via: "registry" })).toBe(1);
      expect(discoveryCreditsPerCompany({ query: "transportadoras", country: "US" })).toBe(1);
    });

    it("keeps the price of a search by signal at one, whatever else it asks: its source is the signal's own", () => {
      expect(discoveryCreditsPerCompany({ signal: "abertura-de-vagas", hasWebsite: true })).toBe(1);
    });

    it("prices the signals whose companies the service charges dear by what they cost: a fleet 40 credits, an online store 25", () => {
      expect(discoveryCreditsPerCompany({ signal: "frota" })).toBe(40);
      expect(discoveryCreditsPerCompany({ signal: "loja-virtual", cnaes: ["4781400"] })).toBe(25);
      expect(discoveryCredits({ requested: 3, criteria: { signal: "frota" } })).toEqual({
        estimate: 120,
        charge: 120,
        refund: 0,
      });
      expect(
        discoveryCredits({ requested: 3, delivered: 1, criteria: { signal: "frota" } }),
      ).toEqual({ estimate: 120, charge: 40, refund: 80 });
    });

    it("prices the estimate, the charge and the refund by that price, and a hold keeps its own", () => {
      const asked = { cnaes: ["4120400"], hasWebsite: true };
      expect(discoveryCredits({ requested: 10, criteria: asked })).toEqual({
        estimate: 20,
        charge: 20,
        refund: 0,
      });
      expect(discoveryCredits({ requested: 10, delivered: 6, criteria: asked })).toEqual({
        estimate: 20,
        charge: 12,
        refund: 8,
      });
      // The price held wins over the criteria, so what is settled is what was held.
      expect(discoveryCredits({ requested: 10, delivered: 6, perCompany: 2 }).charge).toBe(12);
      expect(discoveryCredits({ requested: 10, perCompany: 1, criteria: asked }).estimate).toBe(10);
    });
  });

  it("prices a discovery search by the companies it delivers, never a flat fee", () => {
    expect(DISCOVERY_CREDITS_PER_COMPANY).toBe(1);
    expect(discoveryCredits({ requested: 5 }).estimate).toBe(5 * DISCOVERY_CREDITS_PER_COMPANY);
    expect(discoveryCredits({ requested: 10 }).estimate).toBe(10 * DISCOVERY_CREDITS_PER_COMPANY);
    expect(discoveryCredits({ requested: 20 }).estimate).toBeGreaterThan(
      discoveryCredits({ requested: 10 }).estimate,
    );
    // Everything delivered: nothing is given back.
    expect(discoveryCredits({ requested: 10, delivered: 10 })).toEqual({
      estimate: 10,
      charge: 10,
      refund: 0,
    });
    // Eight of ten: eight are charged and two are given back.
    expect(discoveryCredits({ requested: 10, delivered: 8 })).toEqual({
      estimate: 10,
      charge: 8,
      refund: 2,
    });
    // Nothing found: everything is given back.
    expect(discoveryCredits({ requested: 10, delivered: 0 })).toEqual({
      estimate: 10,
      charge: 0,
      refund: 10,
    });
    // More than asked is never charged.
    expect(discoveryCredits({ requested: 5, delivered: 9 }).charge).toBe(5);
    // Nonsense counts are treated as none.
    expect(discoveryCredits({ requested: -3 }).estimate).toBe(0);
    expect(discoveryCredits({ requested: Number.NaN }).estimate).toBe(0);
    expect(discoveryCredits({ requested: 7.9 }).estimate).toBe(7);
  });

  it("lets only the small lookups spend without a cost card", () => {
    for (const action of [
      "enrich.person",
      "enrich.company",
      "enrich.email",
      "signal.source",
    ] as const) {
      expect(PLATFORM_ACTION_CREDITS[action], action).toBeLessThanOrEqual(
        SPEND_WITHOUT_CARD_MAX_CREDITS,
      );
    }
    // What costs more asks first: a committee person and a search of companies (a hidden-customer test needs a person to approve it anyway).
    expect(PLATFORM_ACTION_CREDITS["enrich.committee_member"]).toBeGreaterThan(
      SPEND_WITHOUT_CARD_MAX_CREDITS,
    );
    expect(PLATFORM_ACTION_CREDITS["signal.probe"]).toBeLessThanOrEqual(
      SPEND_WITHOUT_CARD_MAX_CREDITS,
    );
    expect(discoveryCredits({ requested: 10 }).estimate).toBeGreaterThan(
      SPEND_WITHOUT_CARD_MAX_CREDITS,
    );
  });
});

describe("the credits that cover a cost in reais", () => {
  it("rounds up to a whole credit, so a check never costs more than it charges", () => {
    expect(creditsForCostBrl(5)).toBe(50);
    expect(creditsForCostBrl(0.49)).toBe(5);
    expect(creditsForCostBrl(0.73)).toBe(8);
    expect(creditsForCostBrl(3.84)).toBe(39);
    expect(creditsForCostBrl(0.04)).toBe(1);
  });

  it("does not round up a division that lands a hair above a whole number", () => {
    expect(creditsForCostBrl(0.3)).toBe(3);
    expect(creditsForCostBrl(0.7)).toBe(7);
  });

  it("is nothing for a cost that is nothing or not a number", () => {
    expect(creditsForCostBrl(0)).toBe(0);
    expect(creditsForCostBrl(-1)).toBe(0);
    expect(creditsForCostBrl(Number.NaN)).toBe(0);
  });
});
