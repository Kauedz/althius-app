import type { Sequence, SequenceStatus } from "@rakazo/contracts";
import { CreateSequenceInput, LIVE_SEQUENCE_STATUSES, nextStepOf } from "@rakazo/contracts";
import type { AccountOpResult } from "./accounts.js";
import type {
  PrismaClient,
  TargetSequence as SequenceRow,
  TargetSequenceStep as StepRow,
} from "./client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

export const SEQUENCE_LIST_LIMIT = 200;

const sequenceInclude = {
  steps: { orderBy: { order: "asc" } },
  account: { select: { name: true, archivedAt: true } },
  createdByBot: { select: { name: true } },
  createdByUser: { select: { name: true } },
} as const;

export type SequenceRowFull = SequenceRow & {
  steps: StepRow[];
  account: { name: string; archivedAt: Date | null };
  createdByBot: { name: string } | null;
  createdByUser: { name: string } | null;
};

function coerceStatus(value: string): SequenceStatus {
  return value === "active" || value === "paused" || value === "ended" ? value : "proposed";
}

export function toSequenceDto(row: SequenceRowFull): Sequence {
  const steps = row.steps.map((step) => ({
    id: step.id,
    order: step.order,
    channel: step.channel as Sequence["steps"][number]["channel"],
    contactId: step.contactId,
    delayDays: step.delayDays,
    title: step.title,
    subject: step.subject,
    body: step.body,
    status: step.status as Sequence["steps"][number]["status"],
    sentAt: step.sentAt ? step.sentAt.toISOString() : null,
  }));
  const status = coerceStatus(row.status);
  const approvedAt = row.approvedAt ? row.approvedAt.toISOString() : null;
  return {
    id: row.id,
    accountId: row.accountId,
    accountName: row.account.name,
    name: row.name,
    status,
    pauseReason: row.pauseReason,
    endedBy: row.endedBy,
    approvedAt,
    nextStep: nextStepOf({ status, approvedAt, steps }),
    createdByName: row.createdByBot?.name ?? row.createdByUser?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    steps,
  };
}

/** The sequences of the space, newest first; one account's, or one status's, when asked. */
export async function listSequenceRows(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  filter: { accountId?: string | undefined; status?: SequenceStatus | undefined },
): Promise<SequenceRowFull[]> {
  return prisma.targetSequence.findMany({
    where: {
      spaceId,
      ...(filter.accountId ? { accountId: filter.accountId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    include: sequenceInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: SEQUENCE_LIST_LIMIT,
  });
}

export async function getSequenceRow(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
): Promise<SequenceRowFull | null> {
  return prisma.targetSequence.findFirst({ where: { id, spaceId }, include: sequenceInclude });
}

type SequenceDb = Pick<PrismaClient, "targetAccount" | "targetContact" | "targetSequence">;

/** A sequence is always proposed first: a person approves it before anything is sent. */
export async function createSequence(
  prisma: SequenceDb,
  spaceId: string,
  input: CreateSequenceInput,
  creator: Creator,
): Promise<AccountOpResult<SequenceRowFull>> {
  const parsed = CreateSequenceInput.parse(input);
  const account = await prisma.targetAccount.findFirst({
    where: { id: parsed.accountId, spaceId },
    select: { id: true, archivedAt: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  if (account.archivedAt) return { ok: false, error: "Account is archived." };
  const live = await prisma.targetSequence.findFirst({
    where: { accountId: parsed.accountId, spaceId, status: { in: [...LIVE_SEQUENCE_STATUSES] } },
    select: { id: true },
  });
  if (live) return { ok: false, error: "This account already has a sequence." };
  const contactIds = [
    ...new Set(parsed.steps.flatMap((step) => (step.contactId ? [step.contactId] : []))),
  ];
  if (contactIds.length > 0) {
    const found = await prisma.targetContact.findMany({
      where: { id: { in: contactIds }, accountId: parsed.accountId, spaceId },
      select: { id: true },
    });
    if (found.length !== contactIds.length) {
      return { ok: false, error: "Contact not found on this account." };
    }
  }
  const row = await prisma.targetSequence.create({
    data: {
      spaceId,
      accountId: parsed.accountId,
      name: parsed.name,
      status: "proposed",
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
      steps: {
        create: parsed.steps.map((step, index) => ({
          spaceId,
          order: index + 1,
          channel: step.channel,
          contactId: step.contactId ?? null,
          delayDays: step.delayDays,
          title: step.title,
          subject: step.subject ?? null,
          body: step.body,
        })),
      },
    },
    include: sequenceInclude,
  });
  return { ok: true, value: row };
}

async function transition(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
  change: {
    from: SequenceStatus | readonly SequenceStatus[];
    data: Record<string, unknown>;
    needsLiveAccount?: boolean;
    refusal: string;
  },
): Promise<AccountOpResult<SequenceRowFull>> {
  const before = await getSequenceRow(prisma, spaceId, id);
  if (!before) return { ok: false, error: "Sequence not found." };
  if (change.needsLiveAccount && before.account.archivedAt) {
    return { ok: false, error: "Account is archived." };
  }
  const { count } = await prisma.targetSequence.updateMany({
    where: {
      id,
      spaceId,
      status: typeof change.from === "string" ? change.from : { in: [...change.from] },
    },
    data: change.data,
  });
  if (count === 0) return { ok: false, error: change.refusal };
  const after = await getSequenceRow(prisma, spaceId, id);
  return after ? { ok: true, value: after } : { ok: false, error: "Sequence not found." };
}

/** The one approval: only a person calls this, and only on a proposed sequence of a live account. */
export function approveSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
  userId: string,
  now: Date = new Date(),
) {
  return transition(prisma, spaceId, id, {
    from: "proposed",
    data: { status: "active", approvedByUserId: userId, approvedAt: now },
    needsLiveAccount: true,
    refusal: "Only a proposed sequence can be approved.",
  });
}

export function rejectSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
) {
  return transition(prisma, spaceId, id, {
    from: "proposed",
    data: { status: "ended", endedBy: "rejected" },
    refusal: "Only a proposed sequence can be rejected.",
  });
}

export function pauseSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
) {
  return transition(prisma, spaceId, id, {
    from: "active",
    data: { status: "paused", pauseReason: "manual" },
    refusal: "Only an active sequence can be paused.",
  });
}

export function resumeSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
) {
  return transition(prisma, spaceId, id, {
    from: "paused",
    data: { status: "active", pauseReason: null },
    needsLiveAccount: true,
    refusal: "Only a paused sequence can be resumed.",
  });
}

export function endSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
) {
  return transition(prisma, spaceId, id, {
    from: LIVE_SEQUENCE_STATUSES,
    data: { status: "ended", endedBy: "manual" },
    refusal: "This sequence already ended.",
  });
}
