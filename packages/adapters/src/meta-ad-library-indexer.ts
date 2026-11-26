import type { PrismaClient } from "@althius/db";
import {
  finishMetaAdIndexRun,
  heartbeatMetaAdIndexRun,
  latestSuccessfulMetaAdIndexRun,
  metaAdIndexIsFresh,
  metaAdIndexIsRunning,
  startMetaAdIndexRun,
  takeQueuedMetaAdIndexRun,
  upsertMetaAdIndexAdvertisers,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { runApifyActorCollect, APIFY_DEFAULT_TIMEOUT_SECONDS } from "./apify-client.js";
import {
  ACCOUNTING_SEGMENT_KEYWORDS,
  advertiserOfMetaAd,
  dedupeAdvertisersByPage,
  foldName,
  type SegmentAdvertiser,
} from "./registry-first-ads.js";
import { ADS_ACTOR, curiousCoderSegmentAdsInput } from "./platform-ads-discovery.js";

/** How long a successful segment index remains fresh enough to skip a live Apify top-up. */
export const META_AD_INDEX_STALE_MS = 24 * 60 * 60 * 1000;
/** Ads requested per segment keyword. A few thousand per segment when all terms finish. */
export const META_AD_INDEX_ADS_PER_TERM = 500;
/** Soft US-dollar cap for one index build (the nightly job and a manual run share this). */
export const META_AD_INDEX_MAX_USD = 1.2;
const TERM_DEADLINE_MS = 15 * 60 * 1000;

export function defaultSegmentKeywords(segment: string): string[] {
  if (segment === "contabilidade") return [...ACCOUNTING_SEGMENT_KEYWORDS];
  return [segment];
}

export function pageKeyOf(advertiser: SegmentAdvertiser): string {
  if (advertiser.pageId) return advertiser.pageId;
  return `name:${foldName(advertiser.name)}`;
}

export function toIndexAdvertiser(advertiser: SegmentAdvertiser): {
  pageKey: string;
  pageId?: string;
  pageName: string;
  pageUrl?: string;
  domains: string[];
  adLibraryUrl?: string;
  adCount?: number;
} {
  return {
    pageKey: pageKeyOf(advertiser),
    ...(advertiser.pageId ? { pageId: advertiser.pageId } : {}),
    pageName: advertiser.name,
    ...(advertiser.pageUrl ? { pageUrl: advertiser.pageUrl } : {}),
    domains: advertiser.domains,
    ...(advertiser.adLibraryUrl ? { adLibraryUrl: advertiser.adLibraryUrl } : {}),
    adCount: 1,
  };
}

/**
 * Pulls BR active Meta ads for one segment, keyword by keyword, with no 55s search deadline.
 * Each finished (or aborted) term is written to the index before the next starts.
 */
export async function buildMetaAdLibraryIndex(input: {
  prisma: PrismaClient;
  token: string;
  segment?: string;
  country?: string;
  keywords?: string[];
  adsPerTerm?: number;
  alreadyCompleted?: string[];
  maxChargeUsd?: number;
  triggeredBy?: string;
  fetchImpl?: typeof fetch;
  runId?: string;
}): Promise<{ adsSeen: number; pagesSeen: number; costUsd: number; status: "succeeded" | "partial" | "failed" }> {
  const segment = input.segment ?? "contabilidade";
  const country = input.country ?? "BR";
  const keywords = input.keywords?.length ? input.keywords : defaultSegmentKeywords(segment);
  const adsPerTerm = input.adsPerTerm ?? META_AD_INDEX_ADS_PER_TERM;
  const maxChargeUsd = input.maxChargeUsd ?? META_AD_INDEX_MAX_USD;
  const fetchImpl = input.fetchImpl ?? fetch;
  const log = getLogger();

  let runId = input.runId;
  if (!runId) {
    const started = await startMetaAdIndexRun(input.prisma, {
      segment,
      country,
      keywords,
      triggeredBy: input.triggeredBy,
    });
    runId = started.id;
  } else {
    await heartbeatMetaAdIndexRun(input.prisma, runId, { keywords });
  }

  let adsSeen = 0;
  let spentUsd = 0;
  let lastError: string | undefined;
  const completed: string[] = [...(input.alreadyCompleted ?? [])];

  try {
    for (const keyword of keywords) {
      if (spentUsd >= maxChargeUsd) break;
      const collected = await runApifyActorCollect({
        token: input.token,
        actorId: ADS_ACTOR,
        input: curiousCoderSegmentAdsInput([keyword], adsPerTerm, country),
        timeoutSeconds: Math.max(APIFY_DEFAULT_TIMEOUT_SECONDS, Math.ceil(TERM_DEADLINE_MS / 1000) + 30),
        deadlineMs: TERM_DEADLINE_MS,
        maxChargeUsd: Math.max(0.05, maxChargeUsd - spentUsd),
        fetcher: fetchImpl,
      });
      const advertisers = dedupeAdvertisersByPage(
        collected.rows.map(advertiserOfMetaAd).filter((row): row is SegmentAdvertiser => Boolean(row)),
      );
      const estimate = 0.0008 * Math.max(collected.rows.length, advertisers.length);
      spentUsd += estimate;
      adsSeen += collected.rows.length;
      await upsertMetaAdIndexAdvertisers(input.prisma, {
        segment,
        country,
        keyword,
        advertisers: advertisers.map(toIndexAdvertiser),
      });
      const { pages } = await countPages(input.prisma, segment, country);
      completed.push(keyword);
      await heartbeatMetaAdIndexRun(input.prisma, runId, {
        adsSeen,
        pagesSeen: pages,
        costMicros: Math.round(spentUsd * 1_000_000),
        completedKeywords: completed,
      });
      log.info("meta ad index term stored", {
        segment,
        keyword,
        rows: collected.rows.length,
        pages: advertisers.length,
        partial: collected.partial,
        spentUsd,
      });
      if (collected.partial && collected.rows.length === 0) {
        lastError = "term ended early with no rows";
      }
    }

    const { pages } = await countPages(input.prisma, segment, country);
    const status = pages > 0 ? (spentUsd >= maxChargeUsd || lastError ? "partial" : "succeeded") : "failed";
    await finishMetaAdIndexRun(input.prisma, runId, {
      status: status === "failed" && lastError ? "failed" : status,
      adsSeen,
      pagesSeen: pages,
      costMicros: Math.round(spentUsd * 1_000_000),
      completedKeywords: completed,
      error: status === "succeeded" ? undefined : lastError,
    });
    return { adsSeen, pagesSeen: pages, costUsd: spentUsd, status };
  } catch (error) {
    const { pages } = await countPages(input.prisma, segment, country).catch(() => ({ pages: 0 }));
    const message = error instanceof Error ? error.message : "index build failed";
    await finishMetaAdIndexRun(input.prisma, runId, {
      status: pages > 0 ? "partial" : "failed",
      adsSeen,
      pagesSeen: pages,
      costMicros: Math.round(spentUsd * 1_000_000),
      completedKeywords: completed,
      error: message,
    });
    log.error("meta ad index build failed", error);
    return { adsSeen, pagesSeen: pages, costUsd: spentUsd, status: pages > 0 ? "partial" : "failed" };
  }
}

async function countPages(prisma: PrismaClient, segment: string, country: string): Promise<{ pages: number }> {
  const pages = await prisma.metaAdLibraryAdvertiser.count({ where: { segment, country } });
  return { pages };
}

/**
 * Nightly (and on demand) builder. A pass returns as soon as a run has started, so the reconciler is not blocked
 * for the minutes of scraping. One run at a time.
 */
export const META_INDEX_NIGHTLY_TZ = "America/Sao_Paulo";

/** Nightly refresh window: 04:00-04:59 in America/Sao_Paulo. Manual/queued runs are not gated. */
export function isMetaIndexNightlyWindow(at: Date, timeZone = META_INDEX_NIGHTLY_TZ): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: false }).format(at),
  );
  return hour === 4;
}

export function createMetaAdLibraryIndexer(deps: {
  prisma: PrismaClient;
  token: () => Promise<string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  maxChargeUsd?: number;
}): (options?: { force?: boolean; segment?: string; deeperOnline?: boolean }) => Promise<void> {
  const now = deps.now ?? Date.now;
  const log = (message: string) => getLogger().info(`meta ad index: ${message}`);
  let running = false;

  return async (options) => {
    if (running) return;
    const segment = options?.segment ?? "contabilidade";
    if (await metaAdIndexIsRunning(deps.prisma)) return;

    const queued = await takeQueuedMetaAdIndexRun(deps.prisma);
    if (!options?.force && !queued && !isMetaIndexNightlyWindow(new Date(now()))) return;
    const last = await latestSuccessfulMetaAdIndexRun(deps.prisma, segment);
    const stale = !metaAdIndexIsFresh(last?.finishedAt ?? null, new Date(now()));
    const pages = await deps.prisma.metaAdLibraryAdvertiser.count({ where: { segment, country: "BR" } });
    const planned = defaultSegmentKeywords(segment);
    const alreadyCompleted: string[] = Array.isArray(last?.completedKeywords) ? [...last.completedKeywords] : [];
    const missing = planned.filter((keyword) => !alreadyCompleted.includes(keyword));
    const deeperOnline = Boolean(options?.deeperOnline && alreadyCompleted.includes("contabilidade online"));
    if (!options?.force && !queued && pages > 0 && !stale && missing.length === 0 && !deeperOnline) return;

    const token = await deps.token().catch(() => undefined);
    if (!token) {
      getLogger().warn("meta ad index skipped: no Apify token");
      return;
    }

    let runId = queued?.id;
    if (!runId) {
      const started = await startMetaAdIndexRun(deps.prisma, {
        segment,
        country: "BR",
        keywords: defaultSegmentKeywords(segment),
        triggeredBy: options?.force ? "manual" : "schedule",
      });
      const older = await deps.prisma.metaAdLibraryIndexRun.findFirst({
        where: {
          id: { not: started.id },
          status: "running",
          heartbeatAt: { gte: new Date(now() - 30 * 60 * 1000) },
        },
        select: { id: true },
      });
      if (older) {
        await finishMetaAdIndexRun(deps.prisma, started.id, {
          status: "failed",
          adsSeen: 0,
          pagesSeen: pages,
          costMicros: 0,
          error: "already running",
        });
        return;
      }
      runId = started.id;
    }

    running = true;
    log(`building ${segment}${queued ? " (queued)" : stale || pages === 0 ? " (stale or missing)" : ""}`);
    const keywords = [
      ...missing,
      ...(deeperOnline ? ["contabilidade online"] : []),
    ];
    void buildMetaAdLibraryIndex({
      prisma: deps.prisma,
      token,
      segment,
      keywords: keywords.length > 0 ? keywords : planned,
      alreadyCompleted,
      adsPerTerm: deeperOnline && missing.length === 0 ? 1_500 : META_AD_INDEX_ADS_PER_TERM,
      triggeredBy: queued ? "manual" : options?.force || deeperOnline ? "manual" : "schedule",
      maxChargeUsd: deps.maxChargeUsd,
      fetchImpl: deps.fetchImpl,
      runId,
    })
      .then((result) =>
        log(
          `${segment} ${result.status}: ${result.pagesSeen} pages, ${result.adsSeen} ads, $${result.costUsd.toFixed(4)}`,
        ),
      )
      .catch((error: unknown) => getLogger().error("meta ad index failed", error))
      .finally(() => {
        running = false;
      });
  };
}
