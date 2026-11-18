import type { DiscoveryActor, PrismaClient } from "@althius/db";
import {
  listAllDiscoveryActors,
  purgeExpiredScrapeRuns,
  recordDiscoveryActorHealth,
  seedDiscoveryActors,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { APIFY_BASE_URL } from "./apify-client.js";

const DAY_MS = 24 * 3_600_000;
const HEALTH_MIN_INTERVAL_MS = 20 * 3_600_000;

type HealthDb = Pick<PrismaClient, "discoveryActor"> &
  Partial<Pick<PrismaClient, "discoveryScrapeRun">>;

/**
 * Reconciles discovery actor registry once per day: ensures seed rows exist, cleans expired scrape caches, and checks
 * each enabled Apify Store actor metadata endpoint (free, zero credits) for availability, disabling dead primaries
 * when an enabled fallback exists for the same signal.
 */
export async function reconcileActorHealth(deps: {
  prisma: HealthDb;
  fetcher?: typeof fetch;
  now?: () => Date;
}): Promise<{ checked: number; failed: number; purgedRuns: number }> {
  const now = (deps.now ?? (() => new Date()))();
  await seedDiscoveryActors(deps.prisma).catch(() => 0);

  let purgedRuns = 0;
  if (deps.prisma.discoveryScrapeRun) {
    purgedRuns = await purgeExpiredScrapeRuns(
      { discoveryScrapeRun: deps.prisma.discoveryScrapeRun },
      now,
    ).catch(() => 0);
  }

  const allActors = await listAllDiscoveryActors(deps.prisma).catch(() => [] as DiscoveryActor[]);
  const enabled = allActors.filter((actor) => actor.enabled);
  const due = enabled.filter(
    (actor) =>
      !actor.lastHealthAt || now.getTime() - actor.lastHealthAt.getTime() >= HEALTH_MIN_INTERVAL_MS,
  );
  if (due.length === 0) return { checked: 0, failed: 0, purgedRuns };

  const fetcher = deps.fetcher ?? fetch;
  let checked = 0;
  let failed = 0;

  for (const actor of due) {
    const reserves = enabled.filter(
      (other) => other.signal === actor.signal && other.id !== actor.id,
    );
    let ok = false;
    let note = "";
    try {
      const response = await fetcher(
        `${APIFY_BASE_URL}/acts/${encodeURIComponent(actor.actorId)}`,
        {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (response.ok) {
        const json = (await response.json().catch(() => null)) as {
          data?: { isDeprecated?: boolean };
        } | null;
        if (json?.data?.isDeprecated) {
          note = "deprecated_in_store";
        } else {
          ok = true;
          note = "ok";
        }
      } else {
        note = `http_${response.status}`;
      }
    } catch (error) {
      note = error instanceof Error ? error.name : "network_error";
    }

    checked += 1;
    if (!ok) {
      failed += 1;
      getLogger().warn("discovery actor health check failed", {
        signal: actor.signal,
        actorId: actor.actorId,
        note,
        reserves: reserves.length,
      });
    }
    await recordDiscoveryActorHealth(deps.prisma, actor.id, {
      ok,
      note,
      now,
      disableOnFailure: !ok && reserves.length > 0,
    }).catch(() => undefined);
  }

  void DAY_MS;
  return { checked, failed, purgedRuns };
}
