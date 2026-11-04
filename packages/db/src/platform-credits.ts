import {
  monthStart,
  nextMonthStart,
  PLATFORM_MONTHLY_ALLOWANCE,
  type PlatformCreditBalance,
  type PlatformCreditSums,
  planPlatformSpend,
  platformCreditBalance,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type Db = Pick<PrismaClient, "platformCreditAccount" | "platformCreditEntry">;
type Tx = Db & Pick<PrismaClient, "$queryRaw">;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

async function loadSums(db: Db, organizationId: string, now: Date): Promise<PlatformCreditSums> {
  const [ever, month] = await Promise.all([
    db.platformCreditEntry.groupBy({
      by: ["kind"],
      where: { organizationId },
      _sum: { credits: true, topupCredits: true },
    }),
    db.platformCreditEntry.groupBy({
      by: ["kind"],
      where: { organizationId, createdAt: { gte: monthStart(now) } },
      _sum: { credits: true, topupCredits: true },
    }),
  ]);
  const of = (rows: typeof ever, kind: string) => rows.find((row) => row.kind === kind)?._sum;
  return {
    grants: of(ever, "grant")?.credits ?? 0,
    topupSpent: of(ever, "spend")?.topupCredits ?? 0,
    topupRefunded: of(ever, "refund")?.topupCredits ?? 0,
    // A spend is journaled as negative credits.
    monthSpent: -(of(month, "spend")?.credits ?? 0),
    monthSpentFromTopup: of(month, "spend")?.topupCredits ?? 0,
    monthRefunded: of(month, "refund")?.credits ?? 0,
    monthRefundedToTopup: of(month, "refund")?.topupCredits ?? 0,
  };
}

async function allowanceOf(db: Db, organizationId: string): Promise<number> {
  const account = await db.platformCreditAccount.findUnique({
    where: { organizationId },
    select: { monthlyAllowance: true },
  });
  return account?.monthlyAllowance ?? PLATFORM_MONTHLY_ALLOWANCE;
}

export type PlatformCredits = {
  balance: PlatformCreditBalance;
  monthlyAllowance: number;
  resetsAt: Date;
};

export async function getPlatformCredits(
  db: Db,
  organizationId: string,
  now: Date,
): Promise<PlatformCredits> {
  const [sums, monthlyAllowance] = await Promise.all([
    loadSums(db, organizationId, now),
    allowanceOf(db, organizationId),
  ]);
  return {
    balance: platformCreditBalance(sums, monthlyAllowance),
    monthlyAllowance,
    resetsAt: nextMonthStart(now),
  };
}

export type PlatformSpendInput = {
  organizationId: string;
  credits: number;
  action: string;
  spaceId?: string | undefined;
  userId?: string | undefined;
  botId?: string | undefined;
  runId?: string | undefined;
  costMicros?: bigint | undefined;
  /** Names this spend, so asking for it again is the same spend and not a second charge. */
  source?: string | undefined;
};

export type PlatformSpendResult =
  | { ok: true; entryId: string | null }
  | { ok: false; balance: PlatformCreditBalance };

/**
 * Spends credits for an action, or says what is left when they do not cover it. The organization's account row is
 * locked while the balance is read and the spend written, so two spends at once never use the same credits.
 * Nothing is written for a free action.
 */
export async function spendPlatformCredits(
  prisma: Pick<PrismaClient, "$transaction">,
  input: PlatformSpendInput,
  now: Date,
): Promise<PlatformSpendResult> {
  if (!Number.isInteger(input.credits) || input.credits < 0) {
    throw new Error("A spend is a whole number of credits, zero or more.");
  }
  if (input.credits === 0) return { ok: true, entryId: null };
  return prisma.$transaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.platformCreditAccount.upsert({
      where: { organizationId: input.organizationId },
      create: { organizationId: input.organizationId },
      update: {},
    });
    await tx.$queryRaw`SELECT "organizationId" FROM platform_credit_accounts WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
    // Under the lock, so two copies of the same call cannot both get past this check.
    if (input.source) {
      const existing = await tx.platformCreditEntry.findUnique({ where: { source: input.source } });
      if (existing) return { ok: true as const, entryId: existing.id };
    }
    const { balance } = await getPlatformCredits(tx, input.organizationId, now);
    const plan = planPlatformSpend(balance, input.credits);
    if (!plan) return { ok: false as const, balance };
    const entry = await tx.platformCreditEntry.create({
      data: {
        organizationId: input.organizationId,
        kind: "spend",
        credits: -input.credits,
        topupCredits: plan.fromTopup,
        action: input.action,
        costMicros: input.costMicros ?? null,
        spaceId: input.spaceId ?? null,
        userId: input.userId ?? null,
        botId: input.botId ?? null,
        runId: input.runId ?? null,
        source: input.source ?? null,
        createdAt: now,
      },
    });
    return { ok: true as const, entryId: entry.id };
  });
}

/** Gives a spend back to where it came from. Safe to call twice: a spend is refunded once. */
export async function refundPlatformCredits(
  db: Db & { platformCreditEntry: Pick<PrismaClient["platformCreditEntry"], "findUnique"> },
  entryId: string,
): Promise<void> {
  const spent = await db.platformCreditEntry.findUnique({ where: { id: entryId } });
  if (!spent || spent.kind !== "spend") return;
  try {
    await db.platformCreditEntry.create({
      data: {
        organizationId: spent.organizationId,
        kind: "refund",
        credits: -spent.credits,
        topupCredits: spent.topupCredits,
        action: spent.action,
        spaceId: spent.spaceId,
        userId: spent.userId,
        botId: spent.botId,
        runId: spent.runId,
        // Dated like the spend, so the refund lands in the month the spend counted in, even after midnight.
        createdAt: spent.createdAt,
        source: `refund:${spent.id}`,
      },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

/** Adds top-up credits that do not expire. The same source is applied only once. */
export async function grantPlatformCredits(
  db: Db,
  input: { organizationId: string; credits: number; source: string },
  now: Date,
): Promise<void> {
  if (!Number.isInteger(input.credits) || input.credits <= 0) {
    throw new Error("A grant is a whole number of credits above zero.");
  }
  try {
    await db.platformCreditEntry.create({
      data: {
        organizationId: input.organizationId,
        kind: "grant",
        credits: input.credits,
        source: input.source,
        createdAt: now,
      },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}
