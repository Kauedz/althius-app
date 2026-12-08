import type { DataProvider, DiscoveryPriceInput, PlatformCreditBalance } from "@althius/contracts";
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
  }): Promise<
    | { ok: true; entryId?: string | null | undefined }
    | { ok: false; balance?: PlatformCreditBalance }
  >;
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
  /** How many qualified companies were asked for, before any credit cap. */
  asked: number;
  /** True when the hold covers fewer companies than asked, because credits ran short. */
  limited: boolean;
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

function reservationOf(
  input: {
    source: string;
    spaceId: string;
    userId?: string | undefined;
    botId?: string | undefined;
    runId?: string | undefined;
  },
  parts: {
    entryId: string | null;
    requested: number;
    asked: number;
    limited: boolean;
    perCompany: number;
    organizationId: string;
  },
): DiscoveryReservation {
  return {
    entryId: parts.entryId,
    requested: parts.requested,
    asked: parts.asked,
    limited: parts.limited,
    perCompany: parts.perCompany,
    source: input.source,
    organizationId: parts.organizationId,
    spaceId: input.spaceId,
    userId: input.userId,
    botId: input.botId,
    runId: input.runId,
  };
}

/**
 * Holds the credits for the companies asked for, or for as many as the workspace can pay (at least one).
 * A search is not blocked for lacking the full N up front: what is available is reserved, the run delivers
 * that many qualified companies, and then it stops and explains. Nothing is held for a free search.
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
): Promise<
  { ok: true; reservation: DiscoveryReservation } | { ok: false; balance?: PlatformCreditBalance }
> {
  const organizationId = await credits.organizationOf(input.spaceId);
  const perCompany = discoveryCreditsPerCompany(input.criteria);
  const asked = Math.max(0, Math.floor(input.requested));
  const { estimate } = discoveryCredits({ requested: asked, perCompany });
  const spend = (amount: number) =>
    credits.spend({
      organizationId,
      credits: amount,
      action: ACTION,
      spaceId: input.spaceId,
      userId: input.userId,
      botId: input.botId,
      runId: input.runId,
      source: input.source,
    });
  const spent = await spend(estimate);
  if (spent.ok) {
    return {
      ok: true,
      reservation: reservationOf(input, {
        entryId: spent.entryId ?? null,
        requested: asked,
        asked,
        limited: false,
        perCompany,
        organizationId,
      }),
    };
  }
  const available = spent.balance?.total ?? 0;
  const affordable = perCompany > 0 ? Math.floor(available / perCompany) : 0;
  if (affordable < 1) return { ok: false, ...(spent.balance ? { balance: spent.balance } : {}) };
  const partial = affordable * perCompany;
  const held = await spend(partial);
  if (!held.ok) return { ok: false, ...(held.balance ? { balance: held.balance } : {}) };
  return {
    ok: true,
    reservation: reservationOf(input, {
      entryId: held.entryId ?? null,
      requested: affordable,
      asked,
      limited: true,
      perCompany,
      organizationId,
    }),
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
