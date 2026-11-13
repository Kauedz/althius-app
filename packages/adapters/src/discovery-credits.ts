import type { DataProvider, DiscoveryPriceInput } from "@althius/contracts";
import { discoveryCredits, discoveryCreditsPerCompany } from "@althius/contracts";
import type { HoldProviderCost } from "./provider-hold.js";

/** What the credits need from the ledger. Narrower than the whole ledger so it can be tested without one. */
export type DiscoveryCredits = {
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
  }): Promise<{ ok: boolean; entryId?: string | null | undefined }>;
  refund(entryId: string): Promise<void>;
  /** What a lookup really cost, on its charge; absent in a ledger that does not keep it. */
  recordCost?(entryId: string, costMicros: bigint): Promise<void>;
  /** What a service billed the platform, on the month's tally, even when nothing was charged. */
  recordProviderCost?(input: {
    organizationId: string;
    provider: DataProvider;
    costMicros: number;
    source: string;
  }): Promise<void>;
  /** Room under the monthly ceiling for what the paid services cost, for a call about to be made. */
  holdProviderCost?: HoldProviderCost;
};

export type DiscoveryReservation = {
  /** The held charge, or null when the search is free (nothing was held). */
  entryId: string | null;
  requested: number;
  /** What each company was priced at when the hold was made, so what is settled is what was held. */
  perCompany: number;
  /** The settle charge is its own entry, under this key plus ":settled". */
  source: string;
  organizationId: string;
  spaceId: string;
  userId?: string | undefined;
  botId?: string | undefined;
  runId?: string | undefined;
};

export type DiscoverySettlement = {
  /** What the delivered companies cost. */
  charged: number;
  /** What was given back because fewer companies were delivered than asked for. */
  refunded: number;
};

const ACTION = "discovery.search";

/**
 * Holds the credits for the companies asked for, before the search starts, so a workspace can never run a search it
 * cannot pay for. The same key is the same hold. Nothing is held for a free search.
 */
export async function reserveDiscoveryCredits(
  credits: DiscoveryCredits,
  input: {
    spaceId: string;
    requested: number;
    /** What the search asks: it sets the price of each company. */
    criteria?: DiscoveryPriceInput | undefined;
    source: string;
    userId?: string | undefined;
    botId?: string | undefined;
    runId?: string | undefined;
  },
): Promise<{ ok: true; reservation: DiscoveryReservation } | { ok: false }> {
  const organizationId = await credits.organizationOf(input.spaceId);
  const perCompany = discoveryCreditsPerCompany(input.criteria);
  const { estimate } = discoveryCredits({ requested: input.requested, perCompany });
  const spent = await credits.spend({
    organizationId,
    credits: estimate,
    action: ACTION,
    spaceId: input.spaceId,
    userId: input.userId,
    botId: input.botId,
    runId: input.runId,
    source: input.source,
  });
  if (!spent.ok) return { ok: false };
  return {
    ok: true,
    reservation: {
      entryId: spent.entryId ?? null,
      requested: Math.max(0, Math.floor(input.requested)),
      perCompany,
      source: input.source,
      organizationId,
      spaceId: input.spaceId,
      userId: input.userId,
      botId: input.botId,
      runId: input.runId,
    },
  };
}

/**
 * Charges what the search delivered and gives back the rest. All delivered: the hold stands. Nothing delivered, or
 * the search failed: the whole hold is given back. In between: the hold is given back and the delivered companies
 * are charged on their own. If the workspace spent the credits in that instant, the companies already delivered are
 * kept and not charged: a workspace is never charged for more than it got.
 */
export async function settleDiscoveryCredits(
  credits: DiscoveryCredits,
  reservation: DiscoveryReservation,
  delivered: number,
): Promise<DiscoverySettlement> {
  const { estimate, charge } = discoveryCredits({
    requested: reservation.requested,
    delivered,
    perCompany: reservation.perCompany,
  });
  if (!reservation.entryId) return { charged: 0, refunded: 0 };
  if (charge === estimate) return { charged: charge, refunded: 0 };
  await credits.refund(reservation.entryId);
  if (charge === 0) return { charged: 0, refunded: estimate };
  const spent = await credits.spend({
    organizationId: reservation.organizationId,
    credits: charge,
    action: ACTION,
    spaceId: reservation.spaceId,
    userId: reservation.userId,
    botId: reservation.botId,
    runId: reservation.runId,
    source: `${reservation.source}:settled`,
  });
  return spent.ok
    ? { charged: charge, refunded: estimate - charge }
    : { charged: 0, refunded: estimate };
}
