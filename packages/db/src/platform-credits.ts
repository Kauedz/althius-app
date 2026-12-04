import {
  monthStart,
  nextMonthStart,
  PLATFORM_MONTHLY_ALLOWANCE,
  type PlatformCreditBalance,
  type PlatformCreditSums,
  planPlatformSpend,
  platformBalanceAfterHolds,
  platformCreditBalance,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type Db = Pick<PrismaClient, "platformCreditAccount" | "platformCreditEntry">;
type Tx = Db & Pick<PrismaClient, "$queryRaw">;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

type SumRows = Array<{
  kind: string;
  _sum: { credits: number | null; topupCredits: number | null };
}>;

function sumsFrom(ever: SumRows, month: SumRows): PlatformCreditSums {
  const of = (rows: SumRows, kind: string) => rows.find((row) => row.kind === kind)?._sum;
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
  return sumsFrom(ever, month);
}

async function allowanceOf(db: Db, organizationId: string): Promise<number> {
  const account = await db.platformCreditAccount.findUnique({
    where: { organizationId },
    select: { monthlyAllowance: true },
  });
  return account?.monthlyAllowance ?? PLATFORM_MONTHLY_ALLOWANCE;
}

/** Credits set aside by holds that are not settled yet. */
export async function heldPlatformCredits(
  db: Pick<PrismaClient, "platformCreditHold">,
  organizationId: string,
): Promise<number> {
  const held = await db.platformCreditHold.aggregate({
    where: { organizationId, status: "held" },
    _sum: { credits: true },
  });
  return held._sum.credits ?? 0;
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

/**
 * The balances of many organizations at once, in three queries however many there are: the journal summed by
 * organization for all time and for this month, and the organizations' own allowances.
 */
export async function listPlatformCredits(
  db: Db,
  organizationIds: string[],
  now: Date,
): Promise<Map<string, PlatformCredits>> {
  if (organizationIds.length === 0) return new Map();
  const where = { organizationId: { in: organizationIds } };
  const [ever, month, accounts] = await Promise.all([
    db.platformCreditEntry.groupBy({
      by: ["organizationId", "kind"],
      where,
      _sum: { credits: true, topupCredits: true },
    }),
    db.platformCreditEntry.groupBy({
      by: ["organizationId", "kind"],
      where: { ...where, createdAt: { gte: monthStart(now) } },
      _sum: { credits: true, topupCredits: true },
    }),
    db.platformCreditAccount.findMany({
      where,
      select: { organizationId: true, monthlyAllowance: true },
    }),
  ]);
  const own = new Map(
    accounts.map((account) => [account.organizationId, account.monthlyAllowance]),
  );
  const resetsAt = nextMonthStart(now);
  return new Map(
    organizationIds.map((id) => {
      const monthlyAllowance = own.get(id) ?? PLATFORM_MONTHLY_ALLOWANCE;
      const sums = sumsFrom(
        ever.filter((row) => row.organizationId === id),
        month.filter((row) => row.organizationId === id),
      );
      return [
        id,
        { balance: platformCreditBalance(sums, monthlyAllowance), monthlyAllowance, resetsAt },
      ];
    }),
  );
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
  /** `reused`: the same source was already spent by an earlier call, so this call did not charge. */
  | { ok: true; entryId: string | null; reused?: true }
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
      if (existing) return { ok: true as const, entryId: existing.id, reused: true as const };
    }
    const { balance: inJournal } = await getPlatformCredits(tx, input.organizationId, now);
    // Credits set aside for unfinished work are not spent twice.
    const balance = platformBalanceAfterHolds(
      inJournal,
      await heldPlatformCredits(raw, input.organizationId),
    );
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
  // A refunded spend no longer blocks the same source: asking again later is a new charge, not a free repeat.
  if (spent.source) {
    await db.platformCreditEntry.updateMany({
      where: { id: spent.id, source: spent.source },
      data: { source: `spent:${spent.id}` },
    });
  }
}

/** Adds top-up credits that do not expire. The same source is applied only once. */
export async function grantPlatformCredits(
  db: Db,
  input: { organizationId: string; credits: number; source: string; userId?: string | undefined },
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
        userId: input.userId ?? null,
        source: input.source,
        createdAt: now,
      },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

/**
 * Sets an organization's own monthly allowance, or clears it with null so the product's default applies again, and
 * journals the change with who made it: an allowance changes what a workspace can spend, so it leaves a trace.
 */
export async function setPlatformMonthlyAllowance(
  prisma: Pick<PrismaClient, "$transaction">,
  input: { organizationId: string; monthlyAllowance: number | null; userId: string },
  now: Date,
): Promise<void> {
  await prisma.$transaction(async (raw) => {
    const tx = raw as unknown as Db;
    await tx.platformCreditAccount.upsert({
      where: { organizationId: input.organizationId },
      create: { organizationId: input.organizationId, monthlyAllowance: input.monthlyAllowance },
      update: { monthlyAllowance: input.monthlyAllowance },
    });
    await tx.platformCreditEntry.create({
      data: {
        organizationId: input.organizationId,
        kind: "allowance",
        // Not money: the allowance that was set, or zero for "back to the default".
        credits: input.monthlyAllowance ?? 0,
        action: input.monthlyAllowance === null ? "allowance.default" : "allowance.set",
        userId: input.userId,
        createdAt: now,
      },
    });
  });
}

/** Writes what a lookup really cost, in millionths of a dollar, on the spend it was made under. */
export async function recordPlatformCost(
  db: Pick<PrismaClient, "platformCreditEntry">,
  entryId: string,
  costMicros: bigint,
): Promise<void> {
  await db.platformCreditEntry.updateMany({ where: { id: entryId }, data: { costMicros } });
}
