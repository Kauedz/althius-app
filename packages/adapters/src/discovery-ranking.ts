import type { PostedWithin } from "@althius/contracts";
import type { FoundCompany } from "./discovery-provider.js";

const DAY_MS = 86_400_000;

const POSTED_WITHIN_DAYS: Record<PostedWithin, number> = {
  "24h": 1,
  "48h": 2,
  "3d": 3,
  "7d": 7,
  "30d": 30,
};

type RankOptions = {
  now?: Date;
  postedWithin?: PostedWithin;
  plausibilityScore?: number;
};

export type RankedFoundCompany = {
  company: FoundCompany;
  score: number;
};

function freshnessOf(
  publishedAt: string | null | undefined,
  windowDays: number,
  nowMs: number,
): number {
  if (!publishedAt) return 0;
  const publishedMs = Date.parse(publishedAt);
  if (!Number.isFinite(publishedMs)) return 0;
  const elapsedMs = nowMs - publishedMs;
  if (elapsedMs <= DAY_MS) return 1;
  const windowMs = windowDays * DAY_MS;
  if (elapsedMs >= windowMs) return 0;
  return 1 - (elapsedMs - DAY_MS) / Math.max(1, windowMs - DAY_MS);
}

function confidenceOf(company: FoundCompany): number {
  const match = company.profile?.match;
  if (!match) return 0;
  return Math.min(1, Math.max(0, match.confidence / 100));
}

function postingsOf(company: FoundCompany): number {
  return Math.min(1, Math.max(0, (company.postings ?? 0) / 3));
}

export function scoreFoundCompanies(
  companies: readonly FoundCompany[],
  options: RankOptions = {},
): RankedFoundCompany[] {
  const nowMs = (options.now ?? new Date()).getTime();
  const windowDays = options.postedWithin ? POSTED_WITHIN_DAYS[options.postedWithin] : 30;
  const plausibility = Math.min(1, Math.max(0, (options.plausibilityScore ?? 0) / 3));

  return companies
    .map((company, index) => {
      const freshness = freshnessOf(company.evidence?.publishedAt, windowDays, nowMs);
      const confidence = confidenceOf(company);
      const postings = postingsOf(company);
      return {
        company,
        index,
        score: freshness * 0.4 + confidence * 0.35 + plausibility * 0.15 + postings * 0.1,
      };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ company, score }) => ({ company, score }));
}

export function rankFoundCompanies(
  companies: readonly FoundCompany[],
  options: RankOptions = {},
): FoundCompany[] {
  return scoreFoundCompanies(companies, options).map(({ company }) => company);
}
