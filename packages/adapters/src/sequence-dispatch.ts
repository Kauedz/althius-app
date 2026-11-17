import type { LimitHit, LinkedinKind, SequenceChannel } from "@althius/contracts";
import {
  brazilHolidayOn,
  isSendTime,
  localClock,
  missingVariables,
  renderSequenceText,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { outcomesOf, replanSender, scheduleOf } from "@althius/db";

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

/**
 * One pass of sending. It first plans again what each person sends, from their connected accounts, across all their
 * sequences (the agenda the screen shows), then sends the steps that have come due in that agenda. The step is taken
 * before it is sent and given back only if the sender refused for good, so a step goes out at most once: an uncertain
 * failure leaves it spent and is counted apart. The window, the sending days, holidays and the night block are
 * checked again at the moment of sending, so a stale agenda can never send in the night. `prisma` must see every
 * space (the worker's system client).
 */
export async function dispatchDueSteps(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
  sender?: SequenceSender | undefined;
  now: Date;
  /** Whether the person has a connected account for a channel, so a step with none is held and says so. */
  hasAccount?:
    | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<boolean>)
    | undefined;
  /** The planning, replaceable in tests. */
  replan?: typeof replanSender | undefined;
}): Promise<SequenceDispatchResult> {
  const { prisma, sender, now } = deps;
  if (!sender) return { sent: 0, uncertain: 0, limitHits: [] };
  const replan = deps.replan ?? replanSender;
  const hasAccount = deps.hasAccount ?? (async () => true);

  const owners = await prisma.targetSequence.findMany({
    where: { status: "active", approvedByUserId: { not: null }, account: { archivedAt: null } },
    select: { spaceId: true, approvedByUserId: true },
    distinct: ["spaceId", "approvedByUserId"],
  });
  const limitHits: OwnedLimitHit[] = [];
  for (const owner of owners) {
    if (!owner.approvedByUserId) continue;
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
