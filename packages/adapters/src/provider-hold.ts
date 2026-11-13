import { randomUUID } from "node:crypto";
import type { DataProvider } from "@althius/contracts";
import { providerCallEstimateMicros } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { releaseProviderHold, reserveProviderCost, settleProviderHold } from "@althius/db";
import { CEILING_MESSAGE, type CostReport, EnrichmentCallError } from "./enrichment.js";

/** A claim on the room a running paid call needs under the workspace's monthly ceiling for what the services cost. */
export interface ProviderHold {
  /** Ends the hold with what the call really cost, in millionths of a US dollar. Nothing: the room is given back. */
  settle(costMicros: number): Promise<void>;
}

/**
 * Asks for room under the ceiling for a call about to be made: a hold, or null when the month's ceiling leaves no room.
 * The database decides under a lock, so it holds across every instance.
 */
export type HoldProviderCost = (input: {
  organizationId: string;
  provider: DataProvider;
  /** What the call may cost at most, in millionths of a US dollar. */
  estimateMicros: number;
}) => Promise<ProviderHold | null>;

/** The ceiling kept in the database, so it holds across every instance. */
export function holdProviderCostIn(prisma: PrismaClient): HoldProviderCost {
  return async ({ organizationId, provider, estimateMicros }) => {
    const reserved = await reserveProviderCost(prisma, {
      organizationId,
      provider,
      estimateMicros,
      source: `hold:${provider}:${randomUUID()}`,
    });
    if (!reserved.ok) return null;
    return {
      settle: (costMicros) =>
        costMicros > 0
          ? settleProviderHold(prisma, reserved.holdId, costMicros)
          : releaseProviderHold(prisma, reserved.holdId),
    };
  };
}

/**
 * Runs one paid call inside the ceiling: it makes the call only if there is room, and ends by writing down what the
 * call cost, however it ended. Without a way to hold (a deployment or a test that keeps no ceiling) the call just runs.
 */
export async function underCeiling<T>(
  hold: HoldProviderCost | undefined,
  organizationId: string | undefined,
  provider: DataProvider,
  estimateMicros: number,
  call: (cost: CostReport) => Promise<T>,
  onCost?: CostReport,
): Promise<T> {
  const claim =
    hold && organizationId ? await hold({ organizationId, provider, estimateMicros }) : undefined;
  if (claim === null) throw new EnrichmentCallError("limit_reached", CEILING_MESSAGE);
  let micros = 0;
  try {
    return await call((cost) => {
      micros += cost;
      onCost?.(cost);
    });
  } finally {
    // A cost that cannot be written leaves the hold to expire, which still counts it against the ceiling.
    await claim?.settle(micros).catch(() => undefined);
  }
}

/**
 * Room for one paid call that is written down after it, by the caller: a hold, null when the ceiling leaves no room, or
 * nothing when no ceiling is kept. The caller settles the hold with what the call cost.
 */
export async function holdFor(
  hold: HoldProviderCost | undefined,
  organizationId: string,
  provider: DataProvider,
  estimateMicros: number = providerCallEstimateMicros(provider),
): Promise<ProviderHold | null | undefined> {
  return hold ? hold({ organizationId, provider, estimateMicros }) : undefined;
}
