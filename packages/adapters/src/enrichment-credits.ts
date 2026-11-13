import {
  type DataProvider,
  PLATFORM_ACTION_CREDITS,
  type PlatformCreditBalance,
} from "@althius/contracts";
import {
  type PrismaClient,
  recordPlatformCost,
  recordProviderCost,
  refundPlatformCredits,
  spendPlatformCredits,
} from "@althius/db";
import {
  type EnrichmentProvider,
  type EnrichmentToolResult,
  planEnrichment,
  runEnrichment,
} from "./enrichment.js";
import { type HoldProviderCost, holdProviderCostIn } from "./provider-hold.js";

/** What the metering needs from the database, kept to three calls so it can be tested without one. */
export type EnrichmentCredits = {
  organizationOf(spaceId: string): Promise<string>;
  spend(input: {
    organizationId: string;
    credits: number;
    action: string;
    spaceId: string;
    userId?: string | undefined;
    botId?: string | undefined;
    runId?: string | undefined;
    source: string;
  }): Promise<{ ok: true; entryId: string | null } | { ok: false; balance: PlatformCreditBalance }>;
  refund(entryId: string): Promise<void>;
  /** Writes what a lookup really cost on the charge it was made under. */
  recordCost(entryId: string, costMicros: bigint): Promise<void>;
  /**
   * Writes what a service billed the platform for a call, on the month's tally of that service, even when nothing was
   * charged to the workspace. The same `source` is written once.
   */
  recordProviderCost?(input: {
    organizationId: string;
    provider: DataProvider;
    costMicros: number;
    source: string;
  }): Promise<void>;
  /** Room under the monthly ceiling for what the paid services cost, for a call about to be made. */
  holdProviderCost?: HoldProviderCost;
};

/**
 * A lookup that is paid for in platform credits: the price is taken before the lookup is made and given back
 * when nothing comes of it, so a workspace pays only for answers and can never spend what it does not have.
 */
export async function enrichWithCredits(input: {
  provider: EnrichmentProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  /** The tool call's own key: the same call, replayed, is the same charge. */
  effectKey: string;
  args: Record<string, unknown>;
}): Promise<EnrichmentToolResult> {
  const plan = planEnrichment(input.args);
  if ("error" in plan) return plan;
  const spent = await input.credits.spend({
    organizationId: await input.credits.organizationOf(input.context.spaceId),
    credits: PLATFORM_ACTION_CREDITS[plan.action],
    action: plan.action,
    spaceId: input.context.spaceId,
    userId: input.context.userId,
    botId: input.botId,
    runId: input.runId,
    source: `spend:${input.effectKey}`,
  });
  if (!spent.ok) {
    return {
      error:
        "Not enough credits left. The monthly credits renew on the 1st, or an admin can add a top-up.",
    };
  }
  let costMicros: number | undefined;
  const result = await runEnrichment(input.provider, plan, (micros) => {
    costMicros = (costMicros ?? 0) + micros;
  });
  // A miss can be billed too, so the cost is written whether or not anything was found.
  if (spent.entryId && costMicros !== undefined) {
    await input.credits.recordCost(spent.entryId, BigInt(costMicros));
  }
  if (!("found" in result && result.found) && spent.entryId) {
    await input.credits.refund(spent.entryId);
  }
  return result;
}

/** The credit calls backed by the database. */
export function platformCreditsOf(prisma: PrismaClient): EnrichmentCredits {
  return {
    organizationOf: async (spaceId) =>
      (
        await prisma.space.findUniqueOrThrow({
          where: { id: spaceId },
          select: { organizationId: true },
        })
      ).organizationId,
    spend: (input) => spendPlatformCredits(prisma, input, new Date()),
    refund: (entryId) => refundPlatformCredits(prisma, entryId),
    recordCost: (entryId, costMicros) => recordPlatformCost(prisma, entryId, costMicros),
    recordProviderCost: (input) => recordProviderCost(prisma, input),
    holdProviderCost: holdProviderCostIn(prisma),
  };
}
