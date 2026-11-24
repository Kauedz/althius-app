import type { PostedWithin } from "@althius/contracts";
import { POSTED_WITHIN_DAYS } from "@althius/contracts";
import type { FoundCompany } from "./discovery-provider.js";

const DAY_MS = 86_400_000;

/** Share capital (BRL) above which a company is treated as a mega-enterprise (e.g. TOTVS, Webmotors, Salesforce). */
const MEGA_ENTERPRISE_CAPITAL_BRL = 50_000_000;

type RankOptions = {
  now?: Date;
  postedWithin?: PostedWithin;
  plausibilityScore?: number;
  /** When false (default), mega-enterprises are down-ranked so SMB/mid-market companies surface first. */
  preferEnterprise?: boolean;
};

export type RankedFoundCompany = {
  company: FoundCompany;
  score: number;
};

function publishedTimeOf(publishedAt: string | null | undefined): number {
  if (!publishedAt) return Number.NEGATIVE_INFINITY;
  const publishedMs = Date.parse(publishedAt);
  return Number.isFinite(publishedMs) ? publishedMs : Number.NEGATIVE_INFINITY;
}

function freshnessOf(
  publishedAt: string | null | undefined,
  windowDays: number,
  nowMs: number,
): number {
  const publishedMs = publishedTimeOf(publishedAt);
  if (publishedMs === Number.NEGATIVE_INFINITY) return 0.3;
  const elapsedMs = nowMs - publishedMs;
  if (elapsedMs <= DAY_MS) return 1;
  const windowMs = windowDays * DAY_MS;
  if (elapsedMs >= windowMs) return 0;
  return 1 - (elapsedMs - DAY_MS) / Math.max(1, windowMs - DAY_MS);
}

const CONFIDENCE_BY_TIER: Record<string, number> = {
  high: 1,
  medium: 0.6,
  low: 0.3,
};

function confidenceOf(company: FoundCompany): number {
  const match = company.profile?.match;
  if (!match) return 0;
  return CONFIDENCE_BY_TIER[match.tier] ?? 0;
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
  const plausibilityScore = options.plausibilityScore === undefined ? 2 : options.plausibilityScore;
  const plausibility = Math.min(1, Math.max(0, plausibilityScore / 3));

  return companies
    .map((company, index) => {
      const freshness = freshnessOf(company.evidence?.publishedAt, windowDays, nowMs);
      const confidence = confidenceOf(company);
      const postings = postingsOf(company);
      const capital = typeof company.profile?.capital === "number" ? company.profile.capital : 0;
      const megaPenalty =
        !options.preferEnterprise && capital >= MEGA_ENTERPRISE_CAPITAL_BRL ? 0.25 : 0;
      const rawScore = freshness * 0.4 + confidence * 0.35 + plausibility * 0.15 + postings * 0.1;
      return {
        company,
        index,
        publishedMs: publishedTimeOf(company.evidence?.publishedAt),
        score: Math.max(0, rawScore - megaPenalty),
      };
    })
    .sort((a, b) => b.score - a.score || b.publishedMs - a.publishedMs || a.index - b.index)
    .map(({ company, score }) => ({ company, score }));
}

export function rankFoundCompanies(
  companies: readonly FoundCompany[],
  options: RankOptions = {},
): FoundCompany[] {
  return scoreFoundCompanies(companies, options).map(({ company }) => company);
}
