import type { LinkedinKind, SequenceChannel } from "@althius/contracts";
import {
  isSendTime,
  missingVariables,
  nextStepOf,
  renderSequenceText,
  sentOnLocalDay,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";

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
export type SequenceDispatchResult = { sent: number; uncertain: number };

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

/**
 * Sends the steps that have fallen due, one per active sequence per run, with the variables of their text filled.
 * The step is taken before it is sent and
 * given back only if the sender refused for good, so a step goes out at most once: an uncertain failure leaves it
 * spent and is counted apart. Without a sender nothing runs. `prisma` must see every space (the worker's system
 * client), since this walks all active sequences.
 */
export async function dispatchDueSteps(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
  sender?: SequenceSender | undefined;
  now: Date;
}): Promise<SequenceDispatchResult> {
  const { prisma, sender, now } = deps;
  if (!sender) return { sent: 0, uncertain: 0 };
  const sequences = await prisma.targetSequence.findMany({
    where: { status: "active", account: { archivedAt: null } },
    include: {
      account: true,
      approvedByUser: { select: { name: true } },
      steps: { orderBy: { order: "asc" }, include: { contact: true } },
    },
  });
  let sent = 0;
  let uncertain = 0;
  for (const sequence of sequences) {
    if (!sequence.approvedByUserId) continue;
    // The sequence's own schedule: its days and hours, its daily cap and the pause between two sends.
    const schedule = {
      timezone: sequence.timezone,
      days: sequence.sendDays,
      windowStart: sequence.windowStart,
      windowEnd: sequence.windowEnd,
      dailyLimit: sequence.dailyLimit,
      intervalMinutes: sequence.intervalMinutes,
      sendOnHolidays: sequence.sendOnHolidays,
    };
    if (!isSendTime(now, schedule)) continue;
    const sentTimes = sequence.steps.flatMap((step) =>
      step.status === "sent" && step.sentAt ? [step.sentAt] : [],
    );
    if (sentOnLocalDay(sentTimes, now, schedule.timezone) >= schedule.dailyLimit) continue;
    const lastSentAt = Math.max(0, ...sentTimes.map((at) => at.getTime()));
    if (now.getTime() - lastSentAt < schedule.intervalMinutes * 60_000) continue;
    const due = nextStepOf({
      status: "active",
      approvedAt: sequence.approvedAt?.toISOString() ?? null,
      steps: sequence.steps.map((step) => ({
        order: step.order,
        delayDays: step.delayDays,
        status: step.status,
        sentAt: step.sentAt?.toISOString() ?? null,
      })),
    });
    if (!due || new Date(due.dueAt) > now) continue;
    const step = sequence.steps.find((candidate) => candidate.order === due.order);
    const contact = step?.contact;
    if (!step || !contact) continue;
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
    try {
      await sender.send({
        channel,
        ...(channel === "linkedin" && linkedinKind !== "message" ? { linkedinKind } : {}),
        spaceId: sequence.spaceId,
        senderUserId: sequence.approvedByUserId,
        accountId: sequence.accountId,
        contactId: contact.id,
        to,
        subject: step.subject === null ? null : renderSequenceText(step.subject, data),
        body: isPlainConnection ? "" : renderSequenceText(step.body, data),
      });
      sent += 1;
    } catch (error) {
      if (error instanceof SequenceSendRefused) {
        await prisma.targetSequenceStep.updateMany({
          where: { id: step.id, status: "sent" },
          data: { status: "pending", sentAt: null },
        });
        continue;
      }
      uncertain += 1;
    }
    if (!sequence.steps.some((other) => other.order > step.order && other.status === "pending")) {
      await prisma.targetSequence.updateMany({
        where: { id: sequence.id, status: "active" },
        data: { status: "ended", endedBy: "completed" },
      });
    }
  }
  return { sent, uncertain };
}
