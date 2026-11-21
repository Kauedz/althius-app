import type { DiscoveryFunnel, DiscoveryFunnelActor } from "@althius/contracts";
import type { SearchStats } from "./discovery-provider.js";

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
