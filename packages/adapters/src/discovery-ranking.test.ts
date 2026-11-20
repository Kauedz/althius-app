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

  it("uses registry confidence to break a tie between equally fresh companies", () => {
    const low = company("Low", hoursAgo(2));
    const high: FoundCompany = {
      ...company("High", hoursAgo(2)),
      profile: {
        match: { method: "domain", confidence: 92, tier: "high" },
      },
    };

    expect(rankFoundCompanies([low, high], { now, postedWithin: "7d" })).toEqual([high, low]);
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

    expect(scoreFoundCompanies([fresh, hiring], { now, postedWithin: "30d" })).toEqual([
      { company: fresh, score: 0.4 },
      { company: hiring, score: 0.1 },
    ]);
  });
});
