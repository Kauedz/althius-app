import type { SequenceChannel } from "@rakazo/contracts";
import { nextStepOf } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";

export interface SequenceMessage {
  channel: SequenceChannel;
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
}

/** Where a step actually goes out. The platform's sender (Unipile) implements this; nothing here knows it. */
export interface SequenceSender {
  send(message: SequenceMessage): Promise<void>;
}

/**
 * The sender refused for good: nothing went out, so the step goes back to pending and the next run tries it again.
 * Any other error from `send` means the outcome is unknown (the message may have gone out), and the step stays spent.
 */
export class SequenceSendRefused extends Error {
  constructor(readonly reason: string) {
    super(`The sender refused: ${reason}`);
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
 * Sends the steps that have fallen due, one per active sequence per run. The step is taken before it is sent and
 * given back only if the sender refused for good, so a step goes out at most once: an uncertain failure leaves it
 * spent and is counted apart. Without a sender nothing runs. `prisma` must see every space (the worker's system
 * client), since this walks all active sequences.
 */
export async function dispatchDueSteps(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
  sender?: SequenceSender | undefined;
  now: Date;
}): Promise<{ sent: number; uncertain: number }> {
  const { prisma, sender, now } = deps;
  if (!sender) return { sent: 0, uncertain: 0 };
  const sequences = await prisma.targetSequence.findMany({
    where: { status: "active", account: { archivedAt: null } },
    include: { steps: { orderBy: { order: "asc" }, include: { contact: true } } },
  });
  let sent = 0;
  let uncertain = 0;
  for (const sequence of sequences) {
    if (!sequence.approvedByUserId) continue;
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
    const to = {
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      linkedinUrl: contact.linkedinUrl,
    };
    if (!reachable(channel, to)) continue;
    const taken = await prisma.targetSequenceStep.updateMany({
      where: { id: step.id, status: "pending" },
      data: { status: "sent", sentAt: now },
    });
    if (taken.count === 0) continue;
    try {
      await sender.send({
        channel,
        spaceId: sequence.spaceId,
        senderUserId: sequence.approvedByUserId,
        to,
        subject: step.subject,
        body: step.body,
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
