import type { PrismaClient } from "@althius/db";
import type { DiscardedSignalItem } from "./company-search-variants.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { collectSignal } from "./signal-tools.js";
import type { SignalCollectorProvider, SignalEvidence } from "./treg-signal-collector.js";

const DEFAULT_BATCH_CONCURRENCY = 3;
const MAX_SIGNALS_PER_BATCH = 20;

export interface SignalBatchItemReport {
  typeId: string;
  status: "found" | "discarded" | "empty" | "error" | "skipped";
  foundCount: number;
  discardedCount: number;
  sourcesChecked: string[];
  queriesAttempted: string[];
  items: Array<{
    sourceId: string;
    title: string;
    url: string | null;
    snippet: string;
    publishedAt: string | null;
    dedupeKey: string;
    confidence?: number | undefined;
  }>;
  discarded: DiscardedSignalItem[];
  usefulFacts: string[];
  error?: string;
}

export interface SignalBatchResult {
  account: { id: string; name: string; domain: string | null };
  company: string;
  checkedCount: number;
  totalFreshItems: number;
  totalDiscardedItems: number;
  creditsSpent: number;
  perSignal: SignalBatchItemReport[];
  usefulFacts: string[];
  next: string;
}

async function runBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const current = nextIdx;
        nextIdx += 1;
        if (current >= items.length) return;
        results[current] = await fn(items[current]!, current);
      }
    }),
  );
  return results;
}

/**
 * Executes a batch of signal checks for one target account with bounded concurrency (default 3),
 * sharing the single per-company per-run credit charge (`signal-check:${runId}:${accountId}`).
 * Eliminates giant multi-signal prompts by executing each signal cleanly in parallel and returning
 * an auditable per-signal status matrix with discarded reasons and useful facts.
 */
export async function runSignalBatch(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal"> &
    Partial<
      Pick<
        PrismaClient,
        | "$queryRaw"
        | "agentSearchLog"
        | "discoveryCandidate"
        | "externalEffect"
        | "signalCheck"
        | "targetInteraction"
        | "targetSequence"
      >
    >;
  collector: SignalCollectorProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  threadId?: string;
  effectKey: string;
  args: Record<string, unknown>;
  concurrency?: number;
  fetcher?: typeof fetch;
  now?: Date;
}): Promise<SignalBatchResult | { error: string }> {
  const rawTypeIds = Array.isArray(input.args.typeIds)
    ? input.args.typeIds.map((v) => String(v ?? "").trim()).filter(Boolean)
    : [];
  const typeIds = [...new Set(rawTypeIds)].slice(0, MAX_SIGNALS_PER_BATCH);
  if (typeIds.length === 0) {
    return { error: "Pass a non-empty typeIds array of catalog signal IDs to check." };
  }

  const concurrency = Math.max(
    1,
    Math.min(5, Math.floor(input.concurrency ?? DEFAULT_BATCH_CONCURRENCY)),
  );

  let resolvedAccount: { id: string; name: string; domain: string | null } | null = null;
  let totalCreditsSpent = 0;

  const perSignal = await runBounded(typeIds, concurrency, async (typeId, idx) => {
    const res = await collectSignal({
      prisma: input.prisma,
      collector: input.collector,
      credits: input.credits,
      context: input.context,
      botId: input.botId,
      runId: input.runId,
      threadId: input.threadId,
      effectKey: `${input.effectKey}:${idx}:${typeId}`,
      args: {
        ...input.args,
        typeId,
      },
      fetcher: input.fetcher,
      now: input.now,
    });

    if ("error" in res) {
      return {
        typeId,
        status: "error" as const,
        foundCount: 0,
        discardedCount: 0,
        sourcesChecked: [],
        queriesAttempted: [],
        items: [],
        discarded: [],
        usefulFacts: [],
        error: res.error,
      };
    }

    if (!resolvedAccount) resolvedAccount = res.account;
    // collectSignal uses an idempotent source key `signal-check:${runId}:${account.id}` across calls in the same run;
    // keep the maximum reported charge so batch summary reflects the real 1-credit cap cleanly.
    totalCreditsSpent = Math.max(totalCreditsSpent, res.creditsSpent);

    const freshItems: SignalEvidence[] = res.sources.flatMap((s) => s.items);
    const discarded = res.discardedItems ?? [];
    const queriesAttempted = res.queriesAttempted ?? [];
    const usefulFacts = res.usefulFacts ?? [];
    const sourcesChecked = res.sources.map((s) => s.sourceId);
    const allSkippedOrErrored =
      res.sources.length > 0 && res.sources.every((s) => Boolean(s.skipped || s.error));

    const status: SignalBatchItemReport["status"] =
      freshItems.length > 0
        ? "found"
        : discarded.length > 0
          ? "discarded"
          : allSkippedOrErrored
            ? "skipped"
            : "empty";

    const firstErr = res.sources.find((s) => s.error || s.skipped);
    return {
      typeId,
      status,
      foundCount: freshItems.length,
      discardedCount: discarded.length,
      sourcesChecked,
      queriesAttempted,
      items: freshItems.slice(0, 5).map((item) => ({
        sourceId: item.sourceId,
        title: item.title,
        url: item.url,
        snippet: item.snippet.slice(0, 320),
        publishedAt: item.publishedAt,
        dedupeKey: item.dedupeKey,
        ...(item.confidence !== undefined ? { confidence: item.confidence } : {}),
      })),
      discarded: discarded.slice(0, 5),
      usefulFacts,
      ...(status === "skipped" && firstErr ? { error: firstErr.error ?? firstErr.skipped } : {}),
    };
  });

  if (!resolvedAccount) {
    const firstError = perSignal.find((p) => p.error)?.error;
    return { error: firstError ?? "Could not resolve target account for signal batch." };
  }

  const account = resolvedAccount as { id: string; name: string; domain: string | null };
  const totalFreshItems = perSignal.reduce((sum, item) => sum + item.foundCount, 0);
  const totalDiscardedItems = perSignal.reduce((sum, item) => sum + item.discardedCount, 0);
  const usefulFacts = [...new Set(perSignal.flatMap((item) => item.usefulFacts))];

  return {
    account,
    company: account.name,
    checkedCount: perSignal.length,
    totalFreshItems,
    totalDiscardedItems,
    creditsSpent: totalCreditsSpent,
    perSignal,
    usefulFacts,
    next: "Review fresh items and record every real, recent signal with signal_add. Then deliver the mandatory 5-section report: (1) Resultado, (2) O que foi checado (fontes e buscas), (3) Por que itens foram descartados ou deram vazio, (4) O que apareceu de útil mesmo assim (porte, setor, capital, tecnologias, histórico), e (5) Próximo passo concreto.",
  };
}
