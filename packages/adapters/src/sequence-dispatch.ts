import type {
  LimitHit,
  LinkedinKind,
  SequenceChannel,
  SequenceCondition,
  WaitReason,
} from "@althius/contracts";
import {
  addBusinessDays,
  brazilHolidayOn,
  isSendTime,
  localClock,
  missingVariables,
  renderSequenceText,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { outcomesOf, pauseSequencesForInteraction, replanSender, scheduleOf } from "@althius/db";

export interface SequenceMessage {
  channel: SequenceChannel;
  linkedinKind?: LinkedinKind;
  spaceId: string;
  /** Whose connected account sends it: whoever approved the sequence. */
  senderUserId: string;
  to: {
    name: string;
    email: string | null;
    phone: string | null;
    linkedinUrl: string | null;
  };
  subject: string | null;
  body: string;
  /** The account and contact the step is for, so a reply can be found for them. */
  accountId?: string;
  contactId?: string | null;
}

/** What one pass of sending did: the steps that went out, and the ones whose outcome is unknown. */
export type SequenceDispatchResult = {
  sent: number;
  uncertain: number;
  /** The limits that held a send back in this pass, with whose they are. */
  limitHits: OwnedLimitHit[];
};

/** Where a step actually goes out. A routed sender (Gmail or Matrix) implements this; nothing here knows it. */
export interface SequenceSender {
  send(message: SequenceMessage): Promise<void>;
}

/**
 * The sender refused for good: nothing went out, so the step goes back to pending and the next run tries it again.
 * Any other error from `send` means the outcome is unknown (the message may have gone out), and the step stays spent.
 */
export class SequenceSendRefused extends Error {
  constructor(
    readonly reason: string,
    readonly detail?: string,
  ) {
    super(`The sender refused: ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "SequenceSendRefused";
  }
}

/** The address a channel needs; a contact without it cannot receive the step. */
function reachable(channel: SequenceChannel, to: SequenceMessage["to"]): boolean {
  if (channel === "email") return Boolean(to.email);
  if (channel === "whatsapp") return Boolean(to.phone);
  return Boolean(to.linkedinUrl);
}

/** Where the planner could not place a send because a limit held it back, so someone can be told. */
export type OwnedLimitHit = LimitHit & { spaceId: string; userId: string };

export type SequenceSendRefusal = {
  spaceId: string;
  userId: string;
  sequenceId: string;
  stepId: string;
  channel: SequenceChannel;
  reason: string;
  detail?: string;
};

function refusalBlocker(error: SequenceSendRefused): {
  waitReason: WaitReason;
  waitDetail: string | null;
} {
  if (error.reason === "no_sender_account") {
    return { waitReason: "no_account", waitDetail: null };
  }
  if (
    error.reason === "invalid_phone" ||
    error.reason === "linkedin_profile_invalid" ||
    error.reason === "whatsapp_unavailable"
  ) {
    return { waitReason: "unreachable", waitDetail: error.reason };
  }
  if (
    error.reason === "daily_limit" ||
    error.reason === "weekly_limit" ||
    error.reason === "sequence_daily_limit"
  ) {
    return { waitReason: error.reason, waitDetail: null };
  }
  return { waitReason: "send_failed", waitDetail: error.reason };
}

type ActiveSequenceOverview = {
  id: string;
  spaceId: string;
  accountId?: string;
  approvedByUserId: string | null;
  outcomes?: unknown;
  steps?: Array<{
    order: number;
    status: string;
    sentAt: Date | null;
    delayDays: number;
    condition: string | null;
    branch: string | null;
  }>;
};

/**
 * Resolves timed-out `no` branches automatically once the preceding trunk steps have all finished sending and the `no`
 * branch wait window (at least 1 business day) has elapsed. Before it follows No, it reads the account's history: if
 * anyone replied or called since the last step went out, the sequence pauses for a person instead, because No means
 * nothing happened.
 */
async function resolveDueBranchTimeouts(
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep"> &
    Partial<Pick<PrismaClient, "targetInteraction">>,
  sequences: ActiveSequenceOverview[],
  now: Date,
): Promise<void> {
  for (const seq of sequences) {
    if (!Array.isArray(seq.steps) || seq.steps.length === 0) continue;
    const ordered = [...seq.steps].sort((a, b) => a.order - b.order);
    const currentOutcomes = outcomesOf(seq.outcomes);
    const updatedOutcomes = { ...currentOutcomes };
    let changed = false;

    const conditions: SequenceCondition[] = ["replied", "connection_accepted", "opened"];
    for (const condition of conditions) {
      if (updatedOutcomes[condition] !== undefined) continue;
      const firstCondStep = ordered.find(
        (s) => s.condition === condition && s.status === "pending",
      );
      if (!firstCondStep) continue;
      const firstNoStep = ordered.find(
        (s) => s.condition === condition && s.status === "pending" && s.branch === "no",
      );
      if (!firstNoStep) continue;
      const before = ordered.filter((s) => s.order < firstCondStep.order);
      if (before.some((s) => s.status === "pending")) continue;
      const sentBefore = before.filter((s) => s.status === "sent" && s.sentAt !== null);
      const lastSentAt = sentBefore[sentBefore.length - 1]?.sentAt;
      if (!lastSentAt) continue;

      const waitDays = Math.max(1, firstNoStep.delayDays);
      const cutoff = new Date(addBusinessDays(lastSentAt.toISOString(), waitDays));
      if (now.getTime() < cutoff.getTime()) continue;

      if (seq.accountId && prisma.targetInteraction) {
        const touched = await prisma.targetInteraction.findFirst({
          where: {
            spaceId: seq.spaceId,
            accountId: seq.accountId,
            occurredAt: { gt: lastSentAt },
            kind: { in: ["email_received", "message_received", "call"] },
          },
          select: { id: true },
        });
        if (touched) {
          await pauseSequencesForInteraction(prisma, seq.spaceId, seq.accountId, now);
          break;
        }
      }

      updatedOutcomes[condition] = "no";
      changed = true;
      await prisma.targetSequenceStep.updateMany({
        where: {
          sequenceId: seq.id,
          spaceId: seq.spaceId,
          status: "pending",
          condition,
          branch: { not: "no" },
        },
        data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
      });
    }

    if (!changed) continue;
    await prisma.targetSequence.updateMany({
      where: { id: seq.id, spaceId: seq.spaceId, status: "active" },
      data: { outcomes: updatedOutcomes },
    });
  }
}

/**
 * One pass of sending. It first resolves any timed-out conditional branches, then plans again what each person sends,
 * from their connected accounts, across all their sequences (the agenda the screen shows), then sends the steps that
 * have come due in that agenda. The step is taken before it is sent and given back only if the sender refused for good,
 * setting the blocking wait reason so a permanent refusal does not spin in an infinite reschedule loop.
 */
export async function dispatchDueSteps(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep"> &
    Partial<Pick<PrismaClient, "targetInteraction">>;
  sender?: SequenceSender | undefined;
  now: Date;
  /** Whether the person has a connected account for a channel, so a step with none is held and says so. */
  hasAccount?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<boolean>)
    | undefined;
  /** The planning, replaceable in tests. */
  replan?: typeof replanSender | undefined;
  /** Called when sending fails with no_sender_account so the DB row can be flagged for reconnection. */
  onAccountLost?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<void> | void)
    | undefined;
  /** Called whenever a step send is refused cleanly so callers can log the root reason. */
  onRefused?: ((refusal: SequenceSendRefusal) => Promise<void> | void) | undefined;
}): Promise<SequenceDispatchResult> {
  const { prisma, sender, now } = deps;
  if (!sender) return { sent: 0, uncertain: 0, limitHits: [] };
  const replan = deps.replan ?? replanSender;
  const hasAccount = deps.hasAccount ?? (async () => true);

  const active = (await prisma.targetSequence.findMany({
    where: { status: "active", approvedByUserId: { not: null }, account: { archivedAt: null } },
    select: {
      id: true,
      spaceId: true,
      accountId: true,
      approvedByUserId: true,
      outcomes: true,
      steps: {
        orderBy: { order: "asc" },
        select: {
          order: true,
          status: true,
          sentAt: true,
          delayDays: true,
          condition: true,
          branch: true,
        },
      },
    },
  })) as unknown as ActiveSequenceOverview[];
  await resolveDueBranchTimeouts(prisma, active, now);

  const limitHits: OwnedLimitHit[] = [];
  const seenOwners = new Set<string>();
  for (const owner of active) {
    if (!owner.approvedByUserId) continue;
    const ownerKey = `${owner.spaceId}\0${owner.approvedByUserId}`;
    if (seenOwners.has(ownerKey)) continue;
    seenOwners.add(ownerKey);
    const planned = await replan(prisma, {
      spaceId: owner.spaceId,
      userId: owner.approvedByUserId,
      now,
      hasAccount,
    });
    for (const hit of planned.limitHits) {
      limitHits.push({ ...hit, spaceId: owner.spaceId, userId: owner.approvedByUserId });
    }
  }

  const due = await prisma.targetSequenceStep.findMany({
    where: {
      status: "pending",
      scheduledAt: { lte: now },
      sequence: {
        status: "active",
        approvedByUserId: { not: null },
        account: { archivedAt: null },
      },
    },
    orderBy: { scheduledAt: "asc" },
    include: {
      contact: true,
      sequence: { include: { account: true, approvedByUser: { select: { name: true } } } },
    },
  });
  let sent = 0;
  let uncertain = 0;
  for (const step of due) {
    const { sequence, contact } = step;
    if (!sequence.approvedByUserId || !contact) continue;
    const schedule = scheduleOf(sequence);
    // The agenda was made a moment ago, but the hours, the days and the holidays are checked once more here.
    if (!isSendTime(now, schedule)) continue;
    if (
      !schedule.sendOnHolidays &&
      brazilHolidayOn(localClock(now, schedule.timezone).day)?.kind === "holiday"
    ) {
      continue;
    }
    // A step of the tree goes out only for the answer it belongs to; with the question unanswered it waits.
    if (step.condition) {
      const answered = outcomesOf(sequence.outcomes)[
        step.condition as keyof ReturnType<typeof outcomesOf>
      ];
      if (answered !== (step.branch ?? "yes")) continue;
    }
    const channel = step.channel as SequenceChannel;
    const linkedinKind = (step.linkedinKind as LinkedinKind | undefined) ?? "message";
    const to = {
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      linkedinUrl: contact.linkedinUrl,
    };
    if (!reachable(channel, to)) continue;
    // What a variable would read. A step with a variable that has no value is held, never sent with its braces.
    const data = {
      account: sequence.account,
      contact: { name: contact.name, role: contact.role, email: contact.email },
      sender: { name: sequence.approvedByUser?.name },
    };
    const isPlainConnection = channel === "linkedin" && linkedinKind === "connection";
    if (
      [step.subject ?? "", isPlainConnection ? "" : step.body].some(
        (text) => missingVariables(text, data).length > 0,
      )
    )
      continue;
    const taken = await prisma.targetSequenceStep.updateMany({
      where: { id: step.id, status: "pending" },
      data: { status: "sent", sentAt: now },
    });
    if (taken.count === 0) continue;
    const renderedSubject = step.subject === null ? null : renderSequenceText(step.subject, data);
    const renderedBody = isPlainConnection ? "" : renderSequenceText(step.body, data);
    try {
      await sender.send({
        channel,
        ...(channel === "linkedin" && linkedinKind !== "message" ? { linkedinKind } : {}),
        spaceId: sequence.spaceId,
        senderUserId: sequence.approvedByUserId,
        accountId: sequence.accountId,
        contactId: contact.id,
        to,
        subject: renderedSubject,
        body: renderedBody,
      });
      sent += 1;
      if (typeof prisma.targetInteraction?.create === "function") {
        const address =
          channel === "email" ? to.email : channel === "whatsapp" ? to.phone : to.linkedinUrl;
        const noteText = (renderedBody || renderedSubject || step.title).trim().slice(0, 1000);
        await prisma.targetInteraction
          .create({
            data: {
              spaceId: sequence.spaceId,
              accountId: sequence.accountId,
              contactId: contact.id,
              kind: channel === "email" ? "email_sent" : "message_sent",
              channel,
              occurredAt: now,
              note: noteText || null,
              address: address ?? null,
              origin: "sequence",
              createdByUserId: sequence.approvedByUserId,
            },
          })
          .catch(() => undefined);
      }
    } catch (error) {
      if (error instanceof SequenceSendRefused) {
        const blocker = refusalBlocker(error);
        await prisma.targetSequenceStep.updateMany({
          where: { id: step.id, status: "sent" },
          data: {
            status: "pending",
            sentAt: null,
            scheduledAt: null,
            waitReason: blocker.waitReason,
            waitDetail: blocker.waitDetail,
          },
        });
        if (error.reason === "no_sender_account" && deps.onAccountLost) {
          await deps.onAccountLost(sequence.spaceId, sequence.approvedByUserId, channel);
        }
        await deps.onRefused?.({
          spaceId: sequence.spaceId,
          userId: sequence.approvedByUserId,
          sequenceId: sequence.id,
          stepId: step.id,
          channel,
          reason: error.reason,
          ...(error.detail ? { detail: error.detail } : {}),
        });
        continue;
      }
      uncertain += 1;
    }
    const left = await prisma.targetSequenceStep.count({
      where: { sequenceId: sequence.id, status: "pending" },
    });
    if (left === 0) {
      await prisma.targetSequence.updateMany({
        where: { id: sequence.id, status: "active" },
        data: { status: "ended", endedBy: "completed" },
      });
    }
  }
  return { sent, uncertain, limitHits };
}
