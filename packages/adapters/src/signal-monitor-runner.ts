import type { SignalSourceId } from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES, signalCollector, signalTopic } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  createSignal,
  knownSignalKeys,
  recentSignalCheck,
  recordAgentSearchLog,
  recordSignalCheck,
  runAsSystem,
  runAsTenant,
} from "@althius/db";
import type { DiscardedSignalItem } from "./company-search-variants.js";
import { classifySignalItem } from "./company-search-variants.js";
import { loadStandingBriefConfig } from "./interruption-policy.js";
import {
  collectBndesByCnpj,
  collectLicitacoesByCnpj,
  collectReengajamentoFromCrm,
  collectRegistroFromReceita,
} from "./native-signal-collectors.js";
import { createSearxngFirecrawlSignalCollector } from "./searxng-firecrawl-signal-collector.js";
import type { SignalFactJudge } from "./signal-fact-verifier.js";
import { requiresFactualProseVerification, verifyProseSignalFact } from "./signal-fact-verifier.js";
import type { SignalCollectorProvider, SignalEvidence } from "./treg-signal-collector.js";
import { createWebProvider } from "./web-provider-factory.js";

/** Default cooldown between recurring self-hosted signal checks for the same account + source. */
export const SIGNAL_MONITOR_COOLDOWN_DAYS = 1;
/** Maximum accounts checked per recurring tick to protect self-hosted SearXNG/Firecrawl RAM. */
export const SIGNAL_MONITOR_MAX_ACCOUNTS_PER_TICK = 10;

export type MonitoredAccountRow = {
  id: string;
  spaceId: string;
  name: string;
  domain: string | null;
  legalIdentifier: string | null;
};

export type SignalMonitorPrisma = Pick<
  PrismaClient,
  "targetAccount" | "targetAccountSignal" | "signalCheck"
> &
  Partial<
    Pick<
      PrismaClient,
      | "$queryRaw"
      | "agentMemoryFact"
      | "agentSearchLog"
      | "funnelEvent"
      | "space"
      | "targetInteraction"
      | "targetSequence"
    >
  >;

export type SignalMonitorInput = {
  prisma: SignalMonitorPrisma;
  collector?: SignalCollectorProvider | undefined;
  spaceId: string;
  organizationId: string;
  /** Signal catalog type IDs to monitor (e.g. `["noticias", "licitacoes", "financiamento-bndes-finep", "registro", "reengajamento"]`). */
  signalTypeIds: string[];
  /** Cooldown in days before re-checking the same account/source. Default: 1 day. */
  cooldownDays?: number;
  /** Cap on accounts checked in one pass. Default: 10. */
  maxAccounts?: number;
  /** Optional provider-neutral LLM judge for free-form prose (`news`/`web`/`serp`). Fails closed when absent. */
  proseFactJudge?: SignalFactJudge | undefined;
  fetcher?: typeof fetch;
  now?: Date;
};

export type SignalMonitorAccountResult = {
  accountId: string;
  company: string;
  checkedSources: SignalSourceId[];
  recorded: number;
  skippedCooldown: number;
};

export type SignalMonitorSummary = {
  spaceId: string;
  accountsChecked: number;
  signalsRecorded: number;
  results: SignalMonitorAccountResult[];
};

/**
 * Always-on recurring signal monitor: scans active target accounts of a single workspace (`spaceId`),
 * collects fresh evidence via zero-credit sources (PNCP, BNDES, local Receita, local CRM, and
 * self-hosted SearXNG + Firecrawl), enforces per-account cooldown, entity-relevance and fail-closed
 * factual prose verification, deduplicates against recorded signals, persists via `createSignal` so
 * `signal_added` funnel events fire, and writes audit logs.
 */
export async function runSpaceSignalMonitor(
  input: SignalMonitorInput,
): Promise<SignalMonitorSummary> {
  const now = input.now ?? new Date();
  const cooldownDays = Math.max(1, input.cooldownDays ?? SIGNAL_MONITOR_COOLDOWN_DAYS);
  const maxAccounts = Math.max(
    1,
    Math.min(50, input.maxAccounts ?? SIGNAL_MONITOR_MAX_ACCOUNTS_PER_TICK),
  );

  const accounts: MonitoredAccountRow[] = await input.prisma.targetAccount.findMany({
    where: {
      spaceId: input.spaceId,
      archivedAt: null,
    },
    orderBy: [{ updatedAt: "desc" }],
    take: maxAccounts,
    select: {
      id: true,
      spaceId: true,
      name: true,
      domain: true,
      legalIdentifier: true,
    },
  });

  const results: SignalMonitorAccountResult[] = [];
  let totalRecorded = 0;

  for (const account of accounts) {
    const checkedSources: SignalSourceId[] = [];
    let recorded = 0;
    let skippedCooldown = 0;
    const cnpjKey = (account.legalIdentifier ?? "").replace(/\D/g, "") || account.id;
    const cnpj14 = cnpjKey.length === 14 ? cnpjKey : null;

    for (const typeId of input.signalTypeIds) {
      const catalog = signalCollector(typeId);
      if (!catalog || catalog.sources.length === 0) continue;

      for (const sourceId of catalog.sources) {
        const via = SIGNAL_SOURCES[sourceId].via;
        const isNativeFree = via === "public-free" || via === "internal";
        if (!isNativeFree && !input.collector) continue;

        const recent = await recentSignalCheck(input.prisma, {
          spaceId: input.spaceId,
          cnpj: cnpjKey,
          sourceId,
          days: cooldownDays,
          now,
        });
        if (recent) {
          skippedCooldown += 1;
          continue;
        }

        const topic = signalTopic(typeId);
        const collected = isNativeFree
          ? sourceId === "pncp-tenders"
            ? await collectLicitacoesByCnpj({
                cnpj: cnpj14,
                companyName: account.name,
                fetcher: input.fetcher,
                now,
              })
            : sourceId === "bndes-operations"
              ? await collectBndesByCnpj({
                  cnpj: cnpj14,
                  companyName: account.name,
                  fetcher: input.fetcher,
                  now,
                })
              : sourceId === "receita-registry"
                ? await collectRegistroFromReceita({
                    prisma: input.prisma,
                    cnpj: cnpj14,
                    companyName: account.name,
                    now,
                  })
                : await collectReengajamentoFromCrm({
                    prisma: input.prisma,
                    spaceId: input.spaceId,
                    accountId: account.id,
                    now,
                  })
          : await input.collector!.collect(
              {
                name: account.name,
                ...(account.domain ? { domain: account.domain } : {}),
                ...(cnpj14 ? { cnpj: cnpj14 } : {}),
                ...(topic ? { topic } : {}),
              },
              sourceId,
              { organizationId: input.organizationId, spaceId: input.spaceId },
            );

        checkedSources.push(sourceId);
        if (collected.error) {
          await logMonitorAudit(input.prisma, {
            spaceId: input.spaceId,
            accountId: account.id,
            signalTypeId: typeId,
            sourceId,
            query: collected.queriesAttempted?.join(" | ") ?? `${account.name} (${sourceId})`,
            items: [],
            error: collected.error,
          });
          continue;
        }

        const known = await knownSignalKeys(
          input.prisma,
          account.id,
          collected.items.map((item) => item.dedupeKey),
        );
        const freshItems: SignalEvidence[] = [];
        const discardedItems: DiscardedSignalItem[] = [];
        const target = {
          name: account.name,
          ...(account.domain ? { domain: account.domain } : {}),
          ...(cnpj14 ? { cnpj: cnpj14 } : {}),
        };
        const needsProseCheck = requiresFactualProseVerification(sourceId);

        for (const item of collected.items) {
          const verdict = classifySignalItem(item, {
            now,
            windowDays: needsProseCheck ? 60 : 90,
            knownDedupeKeys: known,
            target,
          });
          if (!verdict.keep) {
            discardedItems.push(verdict.discarded);
            continue;
          }
          if (needsProseCheck) {
            // Barrier 2 (fail-closed): unstructured web/news items are NEVER auto-saved into
            // target_account_signals without explicit factual confirmation from the rubric judge.
            const verified = await verifyProseSignalFact({
              target,
              item,
              signalTypeId: typeId,
              judge: input.proseFactJudge,
            });
            if (!verified.accepted) {
              discardedItems.push({
                url: item.url,
                title: item.title,
                snippet: item.snippet.slice(0, 240),
                publishedAt: item.publishedAt,
                reason: verified.reason === "outra_empresa" ? "outra_empresa" : "sem_relacao",
                detail: verified.detail,
              });
              continue;
            }
            const verifiedItem: SignalEvidence = {
              ...item,
              title: verified.verdict.summary || item.title,
              publishedAt: verified.verdict.eventDate ?? item.publishedAt,
              confidence: verified.verdict.confidence,
            };
            if (verified.verdict.eventDate) {
              const dateVerdict = classifySignalItem(verifiedItem, {
                now,
                windowDays: 60,
                knownDedupeKeys: known,
              });
              if (!dateVerdict.keep) {
                discardedItems.push(dateVerdict.discarded);
                continue;
              }
            }
            freshItems.push(verifiedItem);
            continue;
          }
          freshItems.push(item);
        }
        await recordSignalCheck(input.prisma, {
          spaceId: input.spaceId,
          cnpj: cnpjKey,
          sourceId,
          found: freshItems.length,
        });

        await logMonitorAudit(input.prisma, {
          spaceId: input.spaceId,
          accountId: account.id,
          signalTypeId: typeId,
          sourceId,
          query: collected.queriesAttempted?.join(" | ") ?? `${account.name} (${sourceId})`,
          items: freshItems,
          discarded: discardedItems,
          usefulFacts: collected.usefulFacts,
        });

        for (const item of freshItems) {
          const phrase = (item.title || item.snippet || topic || typeId).slice(0, 240);
          // Prefer `createSignal` so `signal_added` FunnelEvent fires cleanly and wakes Revenue OS triggers.
          if (typeof input.prisma.targetAccount.findFirst === "function") {
            const created = await createSignal(
              input.prisma,
              input.spaceId,
              {
                accountId: account.id,
                phrase,
                typeId,
                source: sourceId,
                evidenceUrl: item.url ?? undefined,
                snippet: item.snippet || item.title,
                publishedAt: item.publishedAt ?? undefined,
                confidence: item.confidence ?? 0.75,
                dedupeKey: item.dedupeKey,
              },
              { createdByBotId: null, createdByUserId: null },
              { detector: "always_on_signal_monitor", costCredits: 0 },
            );
            if (created.ok && !created.duplicate) {
              recorded += 1;
              totalRecorded += 1;
            }
          } else {
            await input.prisma.targetAccountSignal.create({
              data: {
                spaceId: input.spaceId,
                accountId: account.id,
                phrase,
                typeId,
                source: sourceId,
                evidenceUrl: item.url,
                snippet: item.snippet || item.title,
                publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
                confidence: item.confidence ?? 0.75,
                dedupeKey: item.dedupeKey,
              },
            });
            recorded += 1;
            totalRecorded += 1;
          }
        }
      }
    }

    results.push({
      accountId: account.id,
      company: account.name,
      checkedSources,
      recorded,
      skippedCooldown,
    });
  }

  return {
    spaceId: input.spaceId,
    accountsChecked: accounts.length,
    signalsRecorded: totalRecorded,
    results,
  };
}

/**
 * Worker reconciler pass: scans active workspaces whose Standing Brief is enabled, running only
 * zero-credit sources (native Receita/PNCP/BNDES/CRM + self-hosted SearXNG when configured).
 */
export async function reconcileAlwaysOnSignals(input: {
  prisma: PrismaClient;
  maxSpaces?: number;
  maxAccountsPerSpace?: number;
  proseFactJudge?: SignalFactJudge | undefined;
  now?: Date;
}): Promise<{ spacesScanned: number; accountsChecked: number; signalsRecorded: number }> {
  const maxSpaces = Math.max(1, Math.min(20, input.maxSpaces ?? 5));
  const maxAccountsPerSpace = Math.max(1, Math.min(10, input.maxAccountsPerSpace ?? 5));
  const collector = createSearxngFirecrawlSignalCollector(process.env, {
    fallbackWeb: createWebProvider(),
  });

  const spaces = await runAsSystem("always-on signal monitor spaces", () =>
    input.prisma.space.findMany({
      where: {
        targetAccounts: { some: { archivedAt: null } },
      },
      orderBy: [{ createdAt: "desc" }],
      take: maxSpaces,
      select: { id: true, organizationId: true },
    }),
  );

  let accountsChecked = 0;
  let signalsRecorded = 0;
  let spacesScanned = 0;

  for (const space of spaces) {
    const summary = await runAsTenant({ spaceId: space.id, userId: "system" }, async () => {
      const config = await loadStandingBriefConfig(input.prisma, space.id);
      if (!config.enabled) return null;
      return runSpaceSignalMonitor({
        prisma: input.prisma,
        collector,
        spaceId: space.id,
        organizationId: space.organizationId,
        signalTypeIds: config.monitorSignals,
        maxAccounts: maxAccountsPerSpace,
        proseFactJudge: input.proseFactJudge,
        now: input.now,
      });
    }).catch(() => null);

    if (summary) {
      spacesScanned += 1;
      accountsChecked += summary.accountsChecked;
      signalsRecorded += summary.signalsRecorded;
    }
  }

  return { spacesScanned, accountsChecked, signalsRecorded };
}

async function logMonitorAudit(
  prisma: SignalMonitorPrisma,
  entry: {
    spaceId: string;
    accountId: string;
    signalTypeId: string;
    sourceId: SignalSourceId;
    query: string;
    items: SignalEvidence[];
    discarded?: DiscardedSignalItem[];
    usefulFacts?: string[];
    error?: string;
  },
) {
  if (typeof prisma.agentSearchLog?.create !== "function") return;
  const discarded = entry.discarded ?? [];
  const urlsVisited = [...entry.items.map((i) => i.url), ...discarded.map((i) => i.url)].filter(
    (u): u is string => Boolean(u),
  );
  const snippets = [
    ...entry.items.map((i) => ({
      ...(i.url ? { url: i.url } : {}),
      title: i.title,
      snippet: i.snippet,
      publishedAt: i.publishedAt,
    })),
    ...discarded.map((i) => ({
      ...(i.url ? { url: i.url } : {}),
      title: i.title,
      snippet: i.snippet,
      publishedAt: i.publishedAt,
      discardReason: `${i.reason}: ${i.detail}`,
    })),
  ];
  await recordAgentSearchLog(prisma as Pick<PrismaClient, "agentSearchLog">, {
    spaceId: entry.spaceId,
    accountId: entry.accountId,
    signalTypeId: entry.signalTypeId,
    toolName: "always_on_signal_monitor",
    query: entry.query,
    strategy: entry.sourceId,
    source: entry.sourceId,
    resultCount: entry.items.length + discarded.length,
    urlsVisited,
    snippets,
    outcome: entry.error
      ? "error"
      : entry.items.length > 0
        ? "found"
        : discarded.length > 0
          ? "discarded"
          : "empty",
    discardReason:
      entry.error ??
      (entry.items.length === 0 && discarded.length > 0
        ? [...new Set(discarded.map((d) => d.reason))].join(", ")
        : null),
    usefulFacts: entry.usefulFacts?.length ? entry.usefulFacts : null,
  }).catch(() => undefined);
}
