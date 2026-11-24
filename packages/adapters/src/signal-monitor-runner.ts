import type { SignalSourceId } from "@althius/core/signal-catalog";
import { signalCollector, signalTopic } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import { knownSignalKeys, recentSignalCheck, recordSignalCheck } from "@althius/db";
import type { SignalCollectorProvider, SignalEvidence } from "./treg-signal-collector.js";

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
>;

export type SignalMonitorInput = {
  prisma: SignalMonitorPrisma;
  collector: SignalCollectorProvider;
  spaceId: string;
  organizationId: string;
  /** Signal catalog type IDs to monitor (e.g. `["noticias", "movimentacao", "mencoes"]`). */
  signalTypeIds: string[];
  /** Cooldown in days before re-checking the same account/source. Default: 1 day. */
  cooldownDays?: number;
  /** Cap on accounts checked in one pass. Default: 10. */
  maxAccounts?: number;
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
 * G31 recurring signal monitor: scans active target accounts of a single workspace (`spaceId`),
 * collects fresh web/news evidence via self-hosted SearXNG + Firecrawl (zero platform credits),
 * enforces per-account cooldown, deduplicates against recorded signals, and persists new evidence.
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

    for (const typeId of input.signalTypeIds) {
      const catalog = signalCollector(typeId);
      if (!catalog || catalog.sources.length === 0) continue;

      for (const sourceId of catalog.sources) {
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
        const collected = await input.collector.collect(
          {
            name: account.name,
            ...(account.domain ? { domain: account.domain } : {}),
            ...(cnpjKey.length === 14 ? { cnpj: cnpjKey } : {}),
            ...(topic ? { topic } : {}),
          },
          sourceId,
          { organizationId: input.organizationId, spaceId: input.spaceId },
        );

        checkedSources.push(sourceId);
        if (collected.error) continue;

        const freshItems = await filterFreshEvidence(input.prisma, account.id, collected.items);
        await recordSignalCheck(input.prisma, {
          spaceId: input.spaceId,
          cnpj: cnpjKey,
          sourceId,
          found: freshItems.length,
        });

        for (const item of freshItems) {
          await input.prisma.targetAccountSignal.create({
            data: {
              spaceId: input.spaceId,
              accountId: account.id,
              phrase: (item.title || item.snippet || topic || typeId).slice(0, 240),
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

async function filterFreshEvidence(
  prisma: Pick<PrismaClient, "targetAccountSignal">,
  accountId: string,
  items: SignalEvidence[],
): Promise<SignalEvidence[]> {
  if (items.length === 0) return [];
  const known = await knownSignalKeys(
    prisma,
    accountId,
    items.map((item) => item.dedupeKey),
  );
  return items.filter((item) => !known.has(item.dedupeKey));
}
