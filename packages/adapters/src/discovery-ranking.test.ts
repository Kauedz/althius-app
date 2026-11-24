import { describe, expect, it } from "vitest";
import type { FoundCompany } from "./discovery-provider.js";
import { rankFoundCompanies, scoreFoundCompanies } from "./discovery-ranking.js";

const company = (name: string, publishedAt?: string): FoundCompany => ({
  name,
  domain: `${name.toLowerCase()}.com.br`,
  ...(publishedAt
    ? {
        evidence: {
          typeId: "abertura-de-vagas",
          phrase: `${name} is hiring`,
          source: "vagas",
          publishedAt,
        },
      }
    : {}),
});

const now = new Date("2026-11-19T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

describe("rankFoundCompanies", () => {
  it("puts a newer job posting ahead of an older one that arrived first", () => {
    const older = company("Older", hoursAgo(20 * 24));
    const newer = company("Newer", hoursAgo(6));

    expect(rankFoundCompanies([older, newer], { now, postedWithin: "30d" })).toEqual([
      newer,
      older,
    ]);
  });

  it("keeps the source order when no posting date is known", () => {
    const first = company("First");
    const second = company("Second");

    expect(rankFoundCompanies([first, second], { now })).toEqual([first, second]);
  });

  it("decays freshness inside the requested window and treats older posts as stale", () => {
    const fresh = company("Fresh", hoursAgo(12));
    const mid = company("Mid", hoursAgo(36));
    const stale = company("Stale", hoursAgo(50));

    expect(rankFoundCompanies([stale, mid, fresh], { now, postedWithin: "48h" })).toEqual([
      fresh,
      mid,
      stale,
    ]);
  });

  it("uses registry tier, not the numeric confidence, to break a tie between equally fresh companies", () => {
    const low = company("Low", hoursAgo(2));
    const high: FoundCompany = {
      ...company("High", hoursAgo(2)),
      profile: {
        match: { method: "domain", confidence: 92, tier: "high" },
      },
    };

    expect(rankFoundCompanies([low, high], { now, postedWithin: "7d" })).toEqual([high, low]);
  });

  it("ranks medium and low tiers below high and above no match by their fixed weights", () => {
    const withTier = (name: string, tier: "high" | "medium" | "low" | "none"): FoundCompany => ({
      ...company(name, hoursAgo(12)),
      profile: { match: { method: "domain", confidence: 100, tier } },
    });
    const high = withTier("High", "high");
    const medium = withTier("Medium", "medium");
    const low = withTier("Low", "low");
    const none = withTier("None", "none");

    expect(
      rankFoundCompanies([low, none, high, medium], { now, plausibilityScore: 0 }).map(
        (found) => found.name,
      ),
    ).toEqual(["High", "Medium", "Low", "None"]);
    const scores = scoreFoundCompanies([high, medium, low, none], {
      now,
      plausibilityScore: 0,
    }).map(({ score }) => score);
    expect(scores[0]).toBeCloseTo(0.75);
    expect(scores[1]).toBeCloseTo(0.61);
    expect(scores[2]).toBeCloseTo(0.505);
    expect(scores[3]).toBeCloseTo(0.4);
  });

  it("scores freshness, confidence, plausibility and postings with the agreed weights", () => {
    const complete: FoundCompany = {
      ...company("Complete", hoursAgo(12)),
      postings: 3,
      profile: {
        match: { method: "domain", confidence: 100, tier: "high" },
      },
    };

    expect(
      scoreFoundCompanies([complete], { now, postedWithin: "30d", plausibilityScore: 3 }),
    ).toEqual([{ company: complete, score: 1 }]);
  });

  it("adds up to a tenth of the score for three postings", () => {
    const fresh = company("Fresh", hoursAgo(12));
    const hiring: FoundCompany = { ...company("Hiring"), postings: 3 };

    const scores = scoreFoundCompanies([fresh, hiring], {
      now,
      postedWithin: "30d",
      plausibilityScore: 0,
    });
    expect(scores[0]?.score).toBeCloseTo(0.4);
    expect(scores[1]?.score).toBeCloseTo(0.22);
  });

  it("gives a missing or invalid date the neutral freshness weight instead of zero", () => {
    const missing = company("Missing");
    const invalid = company("Invalid", "not-a-date");

    const scores = scoreFoundCompanies([missing, invalid], { now, plausibilityScore: 0 });
    expect(scores.every(({ score }) => Math.abs(score - 0.12) < 1e-9)).toBe(true);
  });

  it("puts the newer posting first when scores are tied", () => {
    const older = company("Older", hoursAgo(12));
    const newer = company("Newer", hoursAgo(2));

    expect(
      rankFoundCompanies([older, newer], { now, postedWithin: "30d", plausibilityScore: 0 }).map(
        (found) => found.name,
      ),
    ).toEqual(["Newer", "Older"]);
  });

  it("uses 2 as the neutral plausibility only when none is passed, keeping an explicit zero", () => {
    const first = company("First", hoursAgo(12));
    const second = company("Second", hoursAgo(12));

    const omitted = scoreFoundCompanies([first], { now });
    const neutral = scoreFoundCompanies([first], { now, plausibilityScore: 2 });
    const explicitZero = scoreFoundCompanies([second], { now, plausibilityScore: 0 });

    expect(omitted[0]?.score).toBeCloseTo(neutral[0]?.score ?? -1);
    expect(omitted[0]?.score).toBeCloseTo(0.5);
    expect(explicitZero[0]?.score).toBeCloseTo(0.4);
  });

  it("down-ranks mega-enterprises (R$ 50M+ capital) below mid-market companies unless enterprise is requested", () => {
    const giant: FoundCompany = {
      ...company("GiantCorp", hoursAgo(4)),
      postings: 3,
      profile: { capital: 500_000_000, match: { method: "domain", confidence: 95, tier: "high" } },
    };
    const smb: FoundCompany = {
      ...company("MidMarket", hoursAgo(4)),
      postings: 1,
      profile: { capital: 2_000_000, match: { method: "domain", confidence: 95, tier: "high" } },
    };

    expect(rankFoundCompanies([giant, smb], { now }).map((c) => c.name)).toEqual([
      "MidMarket",
      "GiantCorp",
    ]);
    expect(
      rankFoundCompanies([giant, smb], { now, preferEnterprise: true }).map((c) => c.name),
    ).toEqual(["GiantCorp", "MidMarket"]);
  });
});
