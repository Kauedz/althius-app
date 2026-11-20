import type { DiscoveryFunnel, DiscoveryFunnelActor } from "@althius/contracts";
import type { SearchStats } from "./discovery-provider.js";

/** The step or source filter that lost the most companies in a search that showed none. */
export type DiscoveryFunnelLoss =
  | "no_postings"
  | "date"
  | "place"
  | "title"
  | "sector"
  | "registry"
  | "shown"
  | "no_site"
  | "rating"
  | "reviews"
  | "not_in_registry"
  | "size"
  | "simples"
  | "mei"
  | "branch"
  | "activity"
  | "closed"
  | "known"
  | "filter";

const LEFT_LOSS_REASONS = new Set<string>([
  "no_site",
  "rating",
  "reviews",
  "not_in_registry",
  "size",
  "simples",
  "mei",
  "branch",
  "activity",
  "closed",
  "known",
]);

/** Names the biggest loss so an empty search can say what stopped the companies, not just that none came. */
export function biggestFunnelLoss(funnel: DiscoveryFunnel): DiscoveryFunnelLoss {
  if (funnel.scraped === 0) return "no_postings";
  const [biggestLeft] = (Object.entries(funnel.left) as [string, number][])
    .filter(([, count]) => count > 0)
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b));
  if (biggestLeft) {
    const reason = biggestLeft[0]!;
    if (reason === "opened" || reason === "posted") return "date";
    if (reason === "place") return "place";
    return LEFT_LOSS_REASONS.has(reason) ? (reason as DiscoveryFunnelLoss) : "filter";
  }
  const drops: [DiscoveryFunnelLoss, number][] = [
    ["date", funnel.dateCut],
    ["place", funnel.placeCut],
    ["title", funnel.scraped - funnel.titleOk],
    ["sector", funnel.titleOk - funnel.sectorOk],
    ["registry", funnel.sectorOk - funnel.matched],
    ["shown", funnel.matched - funnel.shown],
  ];
  const biggest = drops.reduce((best, drop) => (drop[1] > best[1] ? drop : best));
  return biggest[1] > 0 ? biggest[0]! : "filter";
}

export function emptyDiscoveryFunnel(): DiscoveryFunnel {
  return {
    scraped: 0,
    dateCut: 0,
    placeCut: 0,
    titleOk: 0,
    matched: 0,
    sectorOk: 0,
    shown: 0,
    left: {},
    actors: [],
  };
}

export function recordDiscoveryStats(
  funnel: DiscoveryFunnel,
  actor: DiscoveryFunnelActor | undefined,
  stats: SearchStats,
) {
  funnel.scraped += stats.returned;
  funnel.titleOk += stats.named;
  funnel.sectorOk += stats.inPlace;
  funnel.matched += (stats.matchedHigh ?? 0) + (stats.matchedMedium ?? 0) + (stats.matchedLow ?? 0);
  if (actor) actor.rows += stats.returned;
  for (const [reason, count] of Object.entries(stats.left ?? {}))
    funnel.left[reason] = (funnel.left[reason] ?? 0) + count;
}

export function finishDiscoveryFunnel(funnel: DiscoveryFunnel, shown: number) {
  funnel.dateCut = (funnel.left.opened ?? 0) + (funnel.left.posted ?? 0);
  funnel.placeCut = funnel.left.place ?? 0;
  funnel.shown = shown;
  return funnel;
}
