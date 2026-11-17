import type {
  LimitHit,
  LinkedinKind,
  LoadProjection,
  QueueSequence,
  QueueStep,
  SendCategory,
  SequenceChannel,
  SequenceCondition,
  WaitReason,
} from "@althius/contracts";
import { bestStart, missingVariables, planSenderQueue, sendCategory } from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import { outcomesOf, scheduleOf } from "./sequences.js";

type PlanDb = Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;

/** How far back the sends of the account are counted: the longest limit is a week. */
const HISTORY_DAYS = 8;

type Blocker = { reason: WaitReason; detail?: string };

/** Whether a conditional step cannot be scheduled yet because its branch question lacks a matching answer. */
function awaitingBranchAnswer(
  step: { condition?: string | null | undefined; branch?: string | null | undefined },
  outcomes: ReturnType<typeof outcomesOf>,
): boolean {
  if (!step.condition) return false;
  const answer = outcomes[step.condition as SequenceCondition];
  return !answer || answer !== (step.branch ?? "yes");
}

/** The address a channel needs; a contact without it cannot receive the step. */
function reachable(
  channel: SequenceChannel,
  to: { email: string | null; phone: string | null; linkedinUrl: string | null },
): boolean {
  if (channel === "email") return Boolean(to.email);
  if (channel === "whatsapp") return Boolean(to.phone);
  return Boolean(to.linkedinUrl);
}

/**
 * Why a step cannot go out whatever the calendar says: no contact, nothing to reach them by, a variable with no
 * value (a step is never sent with its braces) or no connected account of the sender's for the channel.
 */
function blockerOf(
  step: {
    channel: string;
    linkedinKind: string;
    subject: string | null;
    body: string;
    waitReason: string | null;
    waitDetail: string | null;
    contact: {
      name: string;
      role: string | null;
      email: string | null;
      phone: string | null;
      linkedinUrl: string | null;
    } | null;
  },
  data: Parameters<typeof missingVariables>[1],
  hasAccount: boolean,
  /** The step belongs to a question of the tree that nobody has answered yet. */
  awaitingAnswer = false,
): Blocker | undefined {
  // Nothing after a question goes out on a guess: the steps behind it wait until it is answered.
  if (awaitingAnswer) return { reason: "awaiting_answer" };
  const { contact } = step;
  if (!contact) return { reason: "no_contact" };
  if (!reachable(step.channel as SequenceChannel, contact)) return { reason: "unreachable" };
  const plainConnection = step.channel === "linkedin" && step.linkedinKind === "connection";
  const missing = [step.subject ?? "", plainConnection ? "" : step.body].flatMap((text) =>
    missingVariables(text, data),
  );
  if (missing.length > 0) return { reason: "missing_variable", detail: missing[0] };
  if (!hasAccount) return { reason: "no_account" };
  // Keep bridge/delivery refusals across replan passes until a user retries or edits the step.
  if (step.waitReason === "send_failed") {
    return { reason: "send_failed", ...(step.waitDetail ? { detail: step.waitDetail } : {}) };
  }
  if (step.waitReason === "unreachable" && step.waitDetail) {
    return { reason: "unreachable", detail: step.waitDetail };
  }
  return undefined;
}

/**
 * Plans everything one person sends from their connected accounts, together, and writes the time (and the reason a
 * step waits) on each pending step. The screen shows these times and the sender sends the steps they have come due
 * for, so what is shown is what happens. Writing only what changed keeps a pass every few seconds cheap.
 */
export async function replanSender(
  prisma: PlanDb,
  input: {
    spaceId: string;
    userId: string;
    now: Date;
    /** Whether the person has a connected account for the channel. */
    hasAccount: (spaceId: string, userId: string, channel: SequenceChannel) => Promise<boolean>;
  },
): Promise<{ limitHits: LimitHit[] }> {
  const { spaceId, userId, now } = input;
  const rows = await prisma.targetSequence.findMany({
    where: {
      spaceId,
      approvedByUserId: userId,
      status: "active",
      account: { archivedAt: null },
    },
    include: {
      account: true,
      approvedByUser: { select: { name: true } },
      steps: { orderBy: { order: "asc" }, include: { contact: true } },
    },
  });
  const sent = await prisma.targetSequenceStep.findMany({
    where: {
      spaceId,
      status: "sent",
      sentAt: { gte: new Date(now.getTime() - HISTORY_DAYS * 86_400_000) },
      sequence: { approvedByUserId: userId },
    },
    select: { sentAt: true, channel: true, linkedinKind: true },
  });

  const accounts = new Map<SequenceChannel, boolean>();
  const accountFor = async (channel: SequenceChannel) => {
    if (!accounts.has(channel)) {
      accounts.set(channel, await input.hasAccount(spaceId, userId, channel));
    }
    return accounts.get(channel) ?? false;
  };

  const sequences: QueueSequence[] = [];
  const current = new Map<
    string,
    { scheduledAt: Date | null; waitReason: string | null; waitDetail: string | null }
  >();
  for (const row of rows) {
    if (!row.approvedAt) continue;
    const outcomes = outcomesOf(row.outcomes);
    const data = {
      account: row.account,
      sender: { name: row.approvedByUser?.name },
    };
    const steps: QueueStep[] = [];
    for (const step of row.steps) {
      current.set(step.id, {
        scheduledAt: step.scheduledAt,
        waitReason: step.waitReason,
        waitDetail: step.waitDetail,
      });
      const channel = step.channel as SequenceChannel;
      const category: SendCategory = sendCategory(channel, step.linkedinKind as LinkedinKind);
      const pending = step.status === "pending";
      const blocked = pending
        ? blockerOf(
            step,
            {
              ...data,
              contact: step.contact
                ? { name: step.contact.name, role: step.contact.role, email: step.contact.email }
                : undefined,
            },
            await accountFor(channel),
            awaitingBranchAnswer(step, outcomes),
          )
        : undefined;
      steps.push({
        id: step.id,
        order: step.order,
        delayDays: step.delayDays,
        category,
        status: step.status as QueueStep["status"],
        sentAt: step.sentAt,
        blocked,
      });
    }
    sequences.push({ id: row.id, approvedAt: row.approvedAt, schedule: scheduleOf(row), steps });
  }

  const history = sent.flatMap((row) =>
    row.sentAt
      ? [
          {
            at: row.sentAt,
            category: sendCategory(
              row.channel as SequenceChannel,
              row.linkedinKind as LinkedinKind,
            ),
          },
        ]
      : [],
  );
  const { steps: planned, limitHits } = planSenderQueue({ now, sequences, history });

  for (const [id, plan] of planned) {
    const before = current.get(id);
    const same =
      before &&
      (before.scheduledAt?.getTime() ?? null) === (plan.scheduledAt?.getTime() ?? null) &&
      before.waitReason === plan.reason &&
      before.waitDetail === (plan.detail ?? null);
    if (same) continue;
    await prisma.targetSequenceStep.updateMany({
      where: { id, status: "pending" },
      data: {
        scheduledAt: plan.scheduledAt,
        waitReason: plan.reason,
        waitDetail: plan.detail ?? null,
      },
    });
  }
  // A sequence that is paused or has ended sends nothing, so its steps keep no time.
  await prisma.targetSequenceStep.updateMany({
    where: {
      status: "pending",
      OR: [{ scheduledAt: { not: null } }, { waitReason: { not: null } }],
      sequence: { approvedByUserId: userId, spaceId, status: { in: ["paused", "ended"] } },
    },
    data: { scheduledAt: null, waitReason: null, waitDetail: null },
  });
  return { limitHits };
}

export async function previewApproval(
  prisma: PlanDb,
  input: { spaceId: string; userId: string; sequenceId: string; now: Date },
): Promise<{
  startAt: Date;
  projection: LoadProjection;
  /** Active sequences of the sender, busiest first, so the person knows what to pause. */
  others: Array<{ id: string; name: string; accountName: string; pendingSteps: number }>;
} | null> {
  const { spaceId, userId, sequenceId, now } = input;
  const proposed = await prisma.targetSequence.findFirst({
    where: {
      id: sequenceId,
      spaceId,
      status: "proposed",
    },
    include: {
      account: true,
      approvedByUser: { select: { name: true } },
      steps: { orderBy: { order: "asc" }, include: { contact: true } },
    },
  });
  if (!proposed) return null;

  const rows = await prisma.targetSequence.findMany({
    where: {
      spaceId,
      approvedByUserId: userId,
      status: "active",
      account: { archivedAt: null },
    },
    include: {
      account: true,
      approvedByUser: { select: { name: true } },
      steps: { orderBy: { order: "asc" }, include: { contact: true } },
    },
  });

  const sent = await prisma.targetSequenceStep.findMany({
    where: {
      spaceId,
      status: "sent",
      sentAt: { gte: new Date(now.getTime() - HISTORY_DAYS * 86_400_000) },
      sequence: { approvedByUserId: userId },
    },
    select: { sentAt: true, channel: true, linkedinKind: true },
  });

  const sequences: QueueSequence[] = [];
  for (const row of rows) {
    if (!row.approvedAt) continue;
    const outcomes = outcomesOf(row.outcomes);
    const data = {
      account: row.account,
      sender: { name: row.approvedByUser?.name },
    };
    const steps: QueueStep[] = [];
    for (const step of row.steps) {
      const channel = step.channel as SequenceChannel;
      const category: SendCategory = sendCategory(channel, step.linkedinKind as LinkedinKind);
      const pending = step.status === "pending";
      const blocked = pending
        ? blockerOf(
            step,
            {
              ...data,
              contact: step.contact
                ? { name: step.contact.name, role: step.contact.role, email: step.contact.email }
                : undefined,
            },
            true,
            awaitingBranchAnswer(step, outcomes),
          )
        : undefined;
      steps.push({
        id: step.id,
        order: step.order,
        delayDays: step.delayDays,
        category,
        status: step.status as QueueStep["status"],
        sentAt: step.sentAt,
        blocked,
      });
    }
    sequences.push({ id: row.id, approvedAt: row.approvedAt, schedule: scheduleOf(row), steps });
  }

  const candidateData = {
    account: proposed.account,
    sender: { name: proposed.approvedByUser?.name },
  };
  const candidateSteps: QueueStep[] = [];
  for (const step of proposed.steps) {
    const channel = step.channel as SequenceChannel;
    const category: SendCategory = sendCategory(channel, step.linkedinKind as LinkedinKind);
    const pending = step.status === "pending";
    const blocked = pending
      ? blockerOf(
          step,
          {
            ...candidateData,
            contact: step.contact
              ? { name: step.contact.name, role: step.contact.role, email: step.contact.email }
              : undefined,
          },
          true,
          Boolean(step.condition),
        )
      : undefined;
    candidateSteps.push({
      id: step.id,
      order: step.order,
      delayDays: step.delayDays,
      category,
      status: step.status as QueueStep["status"],
      sentAt: step.sentAt,
      blocked,
    });
  }
  const candidate: QueueSequence = {
    id: proposed.id,
    approvedAt: now,
    schedule: scheduleOf(proposed),
    steps: candidateSteps,
  };

  const history = sent.flatMap((row) =>
    row.sentAt
      ? [
          {
            at: row.sentAt,
            category: sendCategory(
              row.channel as SequenceChannel,
              row.linkedinKind as LinkedinKind,
            ),
          },
        ]
      : [],
  );

  const { startAt, projection } = bestStart({
    now,
    sequences,
    history,
    candidate,
  });

  const others = rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      accountName: row.account.name,
      pendingSteps: row.steps.filter((s) => s.status === "pending").length,
    }))
    .sort((a, b) => b.pendingSteps - a.pendingSteps)
    .slice(0, 5);

  return {
    startAt,
    projection,
    others,
  };
}
