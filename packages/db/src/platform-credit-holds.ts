// W3b: reserva de créditos (hold → charge ou release).
// Copiado do OpenBot: apps/auth-api/src/server/credit-spending.ts (CreditSpending.hold/start/settle/find/sweep,
// sameRequest, toHold) -> packages/db/src/platform-credit-holds.ts. Mesma máquina de estados (held → charged |
// released), mesmos resultados e prazos; o SQL do D1 virou Prisma numa transação Postgres com a linha da conta
// travada, e o gasto entra no diário de créditos do Althius (platform_credit_entries) só quando cobra.
import {
  CREDIT_HOLD_LIMIT_MS,
  CREDIT_HOLD_OUTCOMES,
  CREDIT_HOLD_START_GRACE_MS,
  CREDIT_HOLD_STATUSES,
  CREDIT_HOLD_SWEEP_BATCH,
  type CreditHoldOutcome,
  type CreditHoldStatus,
  type CreditJobResult,
  type PlatformCreditBalance,
  planPlatformSpend,
  platformBalanceAfterHolds,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { getPlatformCredits, heldPlatformCredits } from "./platform-credits.js";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export interface CreditHoldInput {
  jobId: string;
  organizationId: string;
  action: string;
  credits: number;
  spaceId?: string | undefined;
  userId?: string | undefined;
  botId?: string | undefined;
  runId?: string | undefined;
}

export interface CreditHold {
  jobId: string;
  organizationId: string;
  action: string;
  credits: number;
  status: CreditHoldStatus;
  outcome: CreditHoldOutcome | null;
  charged: number | null;
  entryId: string | null;
  failureReason: string | null;
}

export type CreditHoldResult =
  | { ok: true; hold: CreditHold }
  | { ok: false; reason: "not_enough"; balance: PlatformCreditBalance }
  | { ok: false; reason: "job_conflict" };

export interface CreditSweepResult {
  abandoned: number;
  expired: number;
}

type HoldRow = {
  jobId: string;
  organizationId: string;
  action: string;
  credits: number;
  status: string;
  outcome: string | null;
  chargedCredits: number | null;
  entryId: string | null;
  failureReason: string | null;
};

function isOneOf<T extends string>(values: readonly T[], value: string | null): value is T {
  return value !== null && (values as readonly string[]).includes(value);
}

/** Copiado do OpenBot: toHold. */
function toHold(row: HoldRow): CreditHold {
  return {
    jobId: row.jobId,
    organizationId: row.organizationId,
    action: row.action,
    credits: row.credits,
    status: isOneOf(CREDIT_HOLD_STATUSES, row.status) ? row.status : "held",
    outcome: isOneOf(CREDIT_HOLD_OUTCOMES, row.outcome) ? row.outcome : null,
    charged: row.chargedCredits,
    entryId: row.entryId,
    failureReason: row.failureReason,
  };
}

/** Copiado do OpenBot: sameRequest. */
function sameRequest(hold: CreditHold, input: CreditHoldInput): boolean {
  return (
    hold.organizationId === input.organizationId &&
    hold.action === input.action &&
    hold.credits === input.credits
  );
}

async function lockAccount(tx: Tx, organizationId: string): Promise<void> {
  await tx.platformCreditAccount.upsert({
    where: { organizationId },
    create: { organizationId },
    update: {},
  });
  await tx.$queryRaw`SELECT "organizationId" FROM platform_credit_accounts WHERE "organizationId" = ${organizationId} FOR UPDATE`;
}

/** Copiado do OpenBot: CreditSpending.find. */
export async function findCreditHold(
  db: Pick<PrismaClient, "platformCreditHold">,
  jobId: string,
): Promise<CreditHold | null> {
  const row = await db.platformCreditHold.findUnique({ where: { jobId } });
  return row ? toHold(row) : null;
}

/**
 * Copiado do OpenBot: CreditSpending.hold. Sets credits aside for a piece of work, or says what is left when they do
 * not cover it. The same job asked again is the same hold; the same job with a different request is refused. Holds
 * of this organization left behind by work that died are given back first, so they never block it for long.
 */
export async function holdPlatformCredits(
  prisma: Pick<PrismaClient, "$transaction">,
  input: CreditHoldInput,
  now: Date,
): Promise<CreditHoldResult> {
  if (!Number.isInteger(input.credits) || input.credits <= 0) {
    throw new Error("A hold is a whole number of credits above zero.");
  }
  return prisma.$transaction(async (tx) => {
    await lockAccount(tx, input.organizationId);
    const stored = await findCreditHold(tx, input.jobId);
    if (stored) {
      return sameRequest(stored, input)
        ? { ok: true as const, hold: stored }
        : { ok: false as const, reason: "job_conflict" as const };
    }
    await sweepHolds(tx, now, input.organizationId);
    const { balance: inJournal } = await getPlatformCredits(tx, input.organizationId, now);
    const balance = platformBalanceAfterHolds(
      inJournal,
      await heldPlatformCredits(tx, input.organizationId),
    );
    if (input.credits > balance.total) {
      return { ok: false as const, reason: "not_enough" as const, balance };
    }
    const row = await tx.platformCreditHold.create({
      data: {
        jobId: input.jobId,
        organizationId: input.organizationId,
        action: input.action,
        credits: input.credits,
        spaceId: input.spaceId ?? null,
        userId: input.userId ?? null,
        botId: input.botId ?? null,
        runId: input.runId ?? null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + CREDIT_HOLD_LIMIT_MS),
      },
    });
    return { ok: true as const, hold: toHold(row) };
  });
}

/** Copiado do OpenBot: CreditSpending.start. The work began, so the hold waits up to its limit, not the grace. */
export async function startCreditHold(
  db: Pick<PrismaClient, "platformCreditHold">,
  jobId: string,
  now: Date,
): Promise<void> {
  await db.platformCreditHold.updateMany({
    where: { jobId, status: "held", startedAt: null },
    data: { startedAt: now },
  });
}

/**
 * Copiado do OpenBot: CreditSpending.settle. Completed work is charged (never more than was held); anything else gives
 * the credits back. Only a held hold settles, so settling twice is harmless, and the journal's spend is named by the
 * job so it is written once.
 */
export async function settleCreditHold(
  prisma: Pick<PrismaClient, "$transaction">,
  jobId: string,
  result: CreditJobResult,
  now: Date,
): Promise<CreditHold | null> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.platformCreditHold.findUnique({ where: { jobId } });
    if (!found) return null;
    await lockAccount(tx, found.organizationId);
    const hold = await tx.platformCreditHold.findUnique({ where: { jobId } });
    if (!hold) return null;
    if (hold.status !== "held") return toHold(hold);
    const completed = result.outcome === "completed";
    const charged = completed
      ? Math.max(0, Math.min(result.charged ?? hold.credits, hold.credits))
      : null;
    let entryId: string | null = null;
    if (charged !== null && charged > 0) {
      // This hold is still counted as held here, so its own credits are put back before the spend is planned.
      const { balance: inJournal } = await getPlatformCredits(tx, hold.organizationId, now);
      const others = (await heldPlatformCredits(tx, hold.organizationId)) - hold.credits;
      const balance = platformBalanceAfterHolds(inJournal, others);
      const plan = planPlatformSpend(balance, Math.min(charged, balance.total)) ?? {
        fromMonthly: 0,
        fromTopup: 0,
      };
      const entry = await tx.platformCreditEntry.upsert({
        where: { source: `spend:${jobId}` },
        create: {
          organizationId: hold.organizationId,
          kind: "spend",
          credits: -charged,
          topupCredits: plan.fromTopup,
          action: hold.action,
          spaceId: hold.spaceId,
          userId: hold.userId,
          botId: hold.botId,
          runId: hold.runId,
          source: `spend:${jobId}`,
          createdAt: now,
        },
        update: {},
      });
      entryId = entry.id;
    }
    const settled = await tx.platformCreditHold.update({
      where: { jobId },
      data: {
        status: completed ? "charged" : "released",
        outcome: result.outcome,
        chargedCredits: charged,
        entryId,
        settledAt: now,
        failureReason: result.outcome === "completed" ? null : (result.reason ?? null),
      },
    });
    return toHold(settled);
  });
}

async function sweepHolds(
  db: Pick<PrismaClient, "platformCreditHold">,
  now: Date,
  organizationId?: string,
): Promise<CreditSweepResult> {
  const scope = organizationId ? { organizationId } : {};
  const abandoned = await db.platformCreditHold.updateMany({
    where: {
      ...scope,
      status: "held",
      startedAt: null,
      createdAt: { lte: new Date(now.getTime() - CREDIT_HOLD_START_GRACE_MS) },
    },
    data: { status: "released", outcome: "abandoned", settledAt: now },
  });
  const expired = await db.platformCreditHold.updateMany({
    where: { ...scope, status: "held", expiresAt: { lte: now } },
    data: { status: "released", outcome: "expired", settledAt: now },
  });
  return { abandoned: abandoned.count, expired: expired.count };
}

/**
 * Copiado do OpenBot: CreditSpending.sweep. Gives back holds whose work never began within the grace, and any hold past
 * its limit, for one organization or for the first organizations that have any. The Althius has no provider to ask
 * about running work, so there is no re-check step: work settles itself.
 */
export async function sweepCreditHolds(
  db: Pick<PrismaClient, "platformCreditHold">,
  now: Date,
  organizationId?: string,
): Promise<CreditSweepResult> {
  if (organizationId) return sweepHolds(db, now, organizationId);
  const due = await db.platformCreditHold.findMany({
    where: {
      status: "held",
      OR: [
        {
          startedAt: null,
          createdAt: { lte: new Date(now.getTime() - CREDIT_HOLD_START_GRACE_MS) },
        },
        { expiresAt: { lte: now } },
      ],
    },
    select: { organizationId: true },
    distinct: ["organizationId"],
    take: CREDIT_HOLD_SWEEP_BATCH,
  });
  const total = { abandoned: 0, expired: 0 };
  for (const { organizationId } of due) {
    const swept = await sweepHolds(db, now, organizationId);
    total.abandoned += swept.abandoned;
    total.expired += swept.expired;
  }
  return total;
}
