import type {
  Sequence,
  SequenceBranch,
  SequenceCondition,
  SequenceStatus,
  UpdateSequenceInput,
} from "@althius/contracts";
import {
  CreateSequenceInput,
  clampWindow,
  DEFAULT_SCHEDULE,
  isReachableContact,
  LIVE_SEQUENCE_STATUSES,
  nextStepOf,
  SequenceSchema,
  UpdateSequenceInput as UpdateSequenceSchema,
} from "@althius/contracts";
import type { AccountOpResult } from "./accounts.js";
import type {
  PrismaClient,
  TargetSequence as SequenceRow,
  TargetSequenceStep as StepRow,
} from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

export const SEQUENCE_LIST_LIMIT = 200;

const sequenceInclude = {
  steps: { orderBy: { order: "asc" } },
  account: {
    select: {
      name: true,
      domain: true,
      archivedAt: true,
      assignedUser: { select: { name: true } },
    },
  },
  approvedByUser: { select: { name: true } },
  createdByBot: { select: { name: true } },
  createdByUser: { select: { name: true } },
} as const;

export type SequenceRowFull = SequenceRow & {
  steps: StepRow[];
  account: {
    name: string;
    domain: string | null;
    archivedAt: Date | null;
    assignedUser?: { name: string } | null;
  };
  approvedByUser?: { name: string } | null;
  createdByBot: { name: string } | null;
  createdByUser: { name: string } | null;
};

function coerceStatus(value: string): SequenceStatus {
  return value === "active" || value === "paused" || value === "ended" ? value : "proposed";
}

/**
 * The schedule a sequence runs by. A window stored from before nights were blocked is cut to the allowed hours, so the
 * screen and the sender never see a window that reaches into the night.
 */
export function scheduleOf(row: {
  timezone: string;
  sendDays: number[];
  windowStart: string;
  windowEnd: string;
  dailyLimit: number;
  intervalMinutes: number;
  sendOnHolidays: boolean;
}): Sequence["schedule"] {
  const window = clampWindow(row.windowStart, row.windowEnd) ?? {
    windowStart: DEFAULT_SCHEDULE.windowStart,
    windowEnd: DEFAULT_SCHEDULE.windowEnd,
  };
  return {
    timezone: row.timezone,
    days: row.sendDays,
    ...window,
    dailyLimit: row.dailyLimit,
    intervalMinutes: row.intervalMinutes,
    sendOnHolidays: row.sendOnHolidays,
  };
}

export function toSequenceDto(row: SequenceRowFull): Sequence {
  const steps = row.steps.map((step) => ({
    id: step.id,
    order: step.order,
    channel: step.channel as Sequence["steps"][number]["channel"],
    linkedinKind: step.linkedinKind as Sequence["steps"][number]["linkedinKind"],
    contactId: step.contactId,
    delayDays: step.delayDays,
    title: step.title,
    subject: step.subject,
    body: step.body,
    status: step.status as Sequence["steps"][number]["status"],
    sentAt: step.sentAt ? step.sentAt.toISOString() : null,
    scheduledAt: step.scheduledAt ? step.scheduledAt.toISOString() : null,
    waitReason: step.waitReason,
    waitDetail: step.waitDetail,
    condition: step.condition as Sequence["steps"][number]["condition"],
    branch: step.branch as Sequence["steps"][number]["branch"],
  }));
  const status = coerceStatus(row.status);
  const approvedAt = row.approvedAt ? row.approvedAt.toISOString() : null;
  return {
    id: row.id,
    accountId: row.accountId,
    accountName: row.account.name,
    accountDomain: row.account.domain,
    name: row.name,
    status,
    pauseReason: row.pauseReason,
    endedBy: row.endedBy,
    approvedAt,
    nextStep: nextStepOf({ status, approvedAt, outcomes: outcomesOf(row.outcomes), steps }),
    createdByName: row.createdByBot?.name ?? row.createdByUser?.name ?? null,
    ownerName:
      row.approvedByUser?.name ?? row.createdByUser?.name ?? row.account.assignedUser?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    schedule: scheduleOf(row),
    steps,
    outcomes: outcomesOf(row.outcomes),
  };
}

/** What the person answered to the questions of the tree; anything that is not an answer is left out. */
export function outcomesOf(value: unknown): NonNullable<Sequence["outcomes"]> {
  const parsed = SequenceSchema.shape.outcomes.safeParse(value);
  return parsed.success ? (parsed.data ?? {}) : {};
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

type StepInputs = ReturnType<typeof CreateSequenceInput.parse>["steps"];

/** Every contact named by a step must belong to the account and have the step's channel address. */
async function validateStepContacts(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  accountId: string,
  steps: StepInputs,
): Promise<string | null> {
  const ids = [...new Set(steps.flatMap((step) => (step.contactId ? [step.contactId] : [])))];
  if (ids.length === 0) return null;
  const found = await prisma.targetContact.findMany({
    where: { id: { in: ids }, accountId, spaceId },
    select: { id: true, email: true, phone: true, linkedinUrl: true },
  });
  if (found.length !== ids.length) return "Contact not found on this account.";
  const byId = new Map(found.map((contact) => [contact.id, contact]));
  for (const step of steps) {
    if (!step.contactId) continue;
    const contact = byId.get(step.contactId) as
      | { id: string; email?: string | null; phone?: string | null; linkedinUrl?: string | null }
      | undefined;
    if (!contact) return "Contact not found on this account.";
    if (step.channel === "linkedin" && "linkedinUrl" in contact && !contact.linkedinUrl) {
      return "Contact does not have a LinkedIn profile on this account.";
    }
    if (step.channel === "email" && "email" in contact && !contact.email) {
      return "Contact does not have an email address on this account.";
    }
    if (step.channel === "whatsapp" && "phone" in contact && !contact.phone) {
      return "Contact does not have a phone number on this account.";
    }
  }
  return null;
}

/**
 * An account with nobody to reach cannot run a sequence: at least one contact needs an e-mail, a LinkedIn profile or a
 * WhatsApp number known to be valid, and a WhatsApp step needs its own contact's number to be one.
 */
async function validateReach(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  accountId: string,
  steps: StepInputs,
): Promise<string | null> {
  const contacts = await prisma.targetContact.findMany({
    where: {
      accountId,
      spaceId,
      OR: [{ committeeStatus: null }, { committeeStatus: { not: "discarded" } }],
    },
    select: {
      id: true,
      email: true,
      phone: true,
      linkedinUrl: true,
      whatsappStatus: true,
      handles: { select: { kind: true, value: true } },
    },
  });
  if (!contacts.some((contact) => isReachableContact(contact))) {
    return "No contact of this account has an e-mail, a LinkedIn profile or a WhatsApp number known to be valid.";
  }
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  for (const step of steps) {
    if (step.channel !== "whatsapp" || !step.contactId) continue;
    if (byId.get(step.contactId)?.whatsappStatus !== "valid") {
      return "That contact's WhatsApp number has not been validated yet.";
    }
  }
  return null;
}

const stepRows = (spaceId: string, steps: StepInputs) =>
  steps.map((step, index) => ({
    spaceId,
    order: index + 1,
    channel: step.channel,
    linkedinKind: step.channel === "linkedin" ? step.linkedinKind : "message",
    contactId: step.contactId ?? null,
    delayDays: step.delayDays,
    // A step that waits on a question belongs to one answer of it; with none named it is the "yes" one.
    condition: step.condition ?? null,
    branch: step.condition ? (step.branch ?? "yes") : null,
    title: step.title,
    subject: step.subject ?? null,
    body: step.body,
  }));

/** A sequence is always proposed first: a person approves it before anything is sent. */
export async function createSequence(
  prisma: SequenceDb,
  spaceId: string,
  input: CreateSequenceInput,
  creator: Creator,
  /** A sequence a person or a bot asks for needs someone to reach; the ones the product drafts itself on an event skip that. */
  options: { reach?: "enforce" | "skip" } = {},
): Promise<AccountOpResult<SequenceRowFull>> {
  const parsed = CreateSequenceInput.parse(input);
  const account = await prisma.targetAccount.findFirst({
    where: { id: parsed.accountId, spaceId },
    select: { id: true, archivedAt: true, assignedUserId: true, createdByUserId: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  if (account.archivedAt) return { ok: false, error: "Account is archived." };
  const owner = account.assignedUserId || account.createdByUserId;
  if (owner && creator.createdByUserId && owner !== creator.createdByUserId) {
    return {
      ok: false,
      error:
        "Esta conta está atribuída a outro usuário. Apenas o responsável pode criar sequências para ela.",
    };
  }
  const contactError = await validateStepContacts(prisma, spaceId, parsed.accountId, parsed.steps);
  if (contactError) {
    return { ok: false, error: contactError };
  }
  if (options.reach !== "skip") {
    const reachError = await validateReach(prisma, spaceId, parsed.accountId, parsed.steps);
    if (reachError) return { ok: false, error: reachError };
  }
  const row = await prisma.targetSequence.create({
    data: {
      spaceId,
      accountId: parsed.accountId,
      name: parsed.name,
      status: "proposed",
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
      steps: { create: stepRows(spaceId, parsed.steps) },
    },
    include: sequenceInclude,
  });
  return { ok: true, value: row };
}

type NewStepRow = Prisma.TargetSequenceStepUncheckedCreateWithoutSequenceInput;

/**
 * How the steps of a sequence are rewritten. A proposed sequence has sent nothing, so its steps are replaced whole. A
 * sequence that is running is changed where it stands: each pending step is updated by its place, and only if it is
 * still pending when the write lands, so a step the sender took a moment ago is never put back to pending and sent
 * twice. Steps already sent are not touched, and a step that gets a new text loses its planned time to be planned again.
 */
function stepsWrite(
  before: SequenceRowFull,
  rows: NewStepRow[],
): Prisma.TargetSequenceStepUpdateManyWithoutSequenceNestedInput {
  if (before.status === "proposed") return { deleteMany: {}, create: rows };
  const existing = new Set(before.steps.map((step) => step.order));
  return {
    deleteMany: { status: "pending", order: { gt: rows.length } },
    updateMany: rows
      .filter((row) => existing.has(row.order))
      .map(({ spaceId: _space, order, status: _status, sentAt: _sentAt, ...content }) => ({
        where: { order, status: "pending" },
        data: { ...content, scheduledAt: null, waitReason: null, waitDetail: null },
      })),
    create: rows.filter((row) => !existing.has(row.order)),
  };
}

/** Changes the name, schedule, or steps of a sequence of a live account. */
export async function updateSequence(
  prisma: SequenceDb,
  spaceId: string,
  input: UpdateSequenceInput,
): Promise<AccountOpResult<SequenceRowFull>> {
  const parsed = UpdateSequenceSchema.parse(input);
  const before = await getSequenceRow(prisma, spaceId, parsed.id);
  if (!before) return { ok: false, error: "Sequence not found." };
  if (before.status === "ended") {
    return { ok: false, error: "This sequence already ended." };
  }
  if (before.account.archivedAt) return { ok: false, error: "Account is archived." };
  if (parsed.steps) {
    const contactError = await validateStepContacts(
      prisma,
      spaceId,
      before.accountId,
      parsed.steps,
    );
    if (contactError) return { ok: false, error: contactError };
  }

  const sentSteps = before.steps
    .filter((s) => s.status === "sent")
    .sort((a, b) => a.order - b.order);
  if (parsed.steps && parsed.steps.length < sentSteps.length) {
    return { ok: false, error: "Cannot remove steps that have already been sent." };
  }

  const newStepRows = parsed.steps
    ? parsed.steps.map((step, index) => {
        const sent = sentSteps[index];
        return {
          spaceId,
          order: index + 1,
          channel: step.channel,
          linkedinKind: step.channel === "linkedin" ? step.linkedinKind : "message",
          contactId: step.contactId ?? null,
          delayDays: index === 0 ? 0 : step.delayDays,
          condition: step.condition ?? null,
          branch: step.condition ? (step.branch ?? "yes") : null,
          title: step.title,
          subject: step.subject ?? null,
          body: step.body,
          status: sent ? ("sent" as const) : ("pending" as const),
          sentAt: sent?.sentAt ?? null,
        };
      })
    : undefined;

  try {
    await prisma.targetSequence.update({
      where: {
        id: parsed.id,
        spaceId,
        status: { in: [...LIVE_SEQUENCE_STATUSES] },
      },
      data: {
        ...(parsed.schedule
          ? {
              timezone: parsed.schedule.timezone,
              sendDays: parsed.schedule.days,
              windowStart: parsed.schedule.windowStart,
              windowEnd: parsed.schedule.windowEnd,
              dailyLimit: parsed.schedule.dailyLimit,
              intervalMinutes: parsed.schedule.intervalMinutes,
              sendOnHolidays: parsed.schedule.sendOnHolidays,
            }
          : {}),
        ...(parsed.name ? { name: parsed.name } : {}),
        ...(newStepRows ? { steps: stepsWrite(before, newStepRows) } : {}),
      },
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2025") {
      return { ok: false, error: "This sequence already ended." };
    }
    throw error;
  }
  const after = await getSequenceRow(prisma, spaceId, parsed.id);
  return after ? { ok: true, value: after } : { ok: false, error: "Sequence not found." };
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

/**
 * Pauses the account's running sequences because someone interacted with it (a reply, a call): a person decides
 * whether to go on. Each one leaves a note in the account's history, from the sequence, saying so.
 */
export async function pauseSequencesForInteraction(
  prisma: Pick<PrismaClient, "targetSequence"> & Partial<Pick<PrismaClient, "targetInteraction">>,
  spaceId: string,
  accountId: string,
  now: Date = new Date(),
): Promise<number> {
  const active = await prisma.targetSequence.findMany({
    where: { accountId, spaceId, status: "active" },
    select: { id: true, name: true },
  });
  if (active.length === 0) return 0;
  const paused = await prisma.targetSequence.updateMany({
    where: { id: { in: active.map((row) => row.id) }, accountId, spaceId, status: "active" },
    data: { status: "paused", pauseReason: "replied" },
  });
  if (typeof prisma.targetInteraction?.create === "function") {
    for (const row of active) {
      await prisma.targetInteraction
        .create({
          data: {
            spaceId,
            accountId,
            kind: "note",
            occurredAt: now,
            note: row.name.slice(0, 200),
            origin: "sequence",
          },
        })
        .catch(() => undefined);
    }
  }
  return paused.count;
}

/**
 * Takes up a sequence again. One that paused because the contact interacted goes on by its Yes path: the question
 * "did they reply?" is answered Yes, and the steps of the No path are left out.
 */
export async function resumeSequence(
  prisma: Pick<PrismaClient, "targetSequence"> & Partial<Pick<PrismaClient, "targetSequenceStep">>,
  spaceId: string,
  id: string,
): Promise<AccountOpResult<SequenceRowFull>> {
  const before = await getSequenceRow(prisma, spaceId, id);
  const result = await transition(prisma, spaceId, id, {
    from: "paused",
    data: { status: "active", pauseReason: null },
    needsLiveAccount: true,
    refusal: "Only a paused sequence can be resumed.",
  });
  if (!result.ok || !prisma.targetSequenceStep) return result;
  const followsYes =
    before?.pauseReason === "replied" &&
    outcomesOf(before.outcomes).replied === undefined &&
    before.steps.some((step) => step.condition === "replied" && step.status === "pending");
  if (followsYes) {
    await prisma.targetSequence.updateMany({
      where: { id, spaceId },
      data: { outcomes: { ...outcomesOf(before?.outcomes), replied: "yes" } },
    });
    await prisma.targetSequenceStep.updateMany({
      where: { sequenceId: id, spaceId, status: "pending", condition: "replied", branch: "no" },
      data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
    });
  }
  const cleared = await prisma.targetSequenceStep.updateMany({
    where: {
      sequenceId: id,
      spaceId,
      status: "pending",
      waitReason: { in: ["send_failed", "unreachable", "no_account"] },
    },
    data: { scheduledAt: null, waitReason: null, waitDetail: null },
  });
  if (cleared.count === 0 && !followsYes) return result;
  const after = await getSequenceRow(prisma, spaceId, id);
  return after ? { ok: true, value: after } : result;
}

/** Removes an ended sequence with its steps; one that is still live must be ended first. */
export async function deleteSequence(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  id: string,
): Promise<AccountOpResult<true>> {
  const { count } = await prisma.targetSequence.deleteMany({
    where: { id, spaceId, status: "ended" },
  });
  return count === 0
    ? { ok: false, error: "Only an ended sequence can be deleted." }
    : { ok: true, value: true };
}

/**
 * Records that a person sent the next step of a running sequence by hand. Only the first pending step can be marked,
 * so the order holds, and the step is taken the way the automatic sender takes it: once, even if both race. The last
 * step ends the sequence as completed.
 */
export async function markStepSent(
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep"> &
    Partial<Pick<PrismaClient, "targetInteraction">>,
  spaceId: string,
  id: string,
  stepId: string,
  now: Date = new Date(),
): Promise<AccountOpResult<SequenceRowFull>> {
  const before = await getSequenceRow(prisma, spaceId, id);
  if (!before) return { ok: false, error: "Sequence not found." };
  if (before.status !== "active" && before.status !== "paused") {
    return { ok: false, error: "Only an active or paused sequence can send a step." };
  }
  const pending = [...before.steps]
    .sort((a, b) => a.order - b.order)
    .filter((s) => s.status === "pending");
  const head = pending[0];
  if (head?.id !== stepId) return { ok: false, error: "Only the next step can be marked as sent." };
  if (head.condition) {
    const answered = outcomesOf(before.outcomes)[head.condition as SequenceCondition];
    if (answered !== (head.branch ?? "yes")) {
      return { ok: false, error: "Answer the sequence question before marking this step as sent." };
    }
  }
  const taken = await prisma.targetSequenceStep.updateMany({
    where: { id: stepId, sequenceId: id, spaceId, status: "pending" },
    data: { status: "sent", sentAt: now },
  });
  if (taken.count === 0) return { ok: false, error: "This step was already sent." };
  if (typeof prisma.targetInteraction?.create === "function") {
    const noteText = (head.body || head.subject || head.title).trim().slice(0, 1000);
    await prisma.targetInteraction
      .create({
        data: {
          spaceId,
          accountId: before.accountId,
          contactId: head.contactId,
          kind: head.channel === "email" ? "email_sent" : "message_sent",
          channel: head.channel,
          occurredAt: now,
          note: noteText || null,
          origin: "sequence",
          createdByUserId: before.approvedByUserId ?? before.createdByUserId ?? null,
        },
      })
      .catch(() => undefined);
  }
  if (pending.length === 1) {
    await prisma.targetSequence.updateMany({
      where: { id, spaceId, status: { in: [...LIVE_SEQUENCE_STATUSES] } },
      data: { status: "ended", endedBy: "completed" },
    });
  }
  const after = await getSequenceRow(prisma, spaceId, id);
  return after ? { ok: true, value: after } : { ok: false, error: "Sequence not found." };
}

/**
 * Records how a question of the tree turned out (was the invitation accepted?). The pending steps that belong to the
 * other answer are left out of the sequence, so only the steps of the answer given go on.
 */
export async function answerSequence(
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">,
  spaceId: string,
  input: { id: string; condition: SequenceCondition; outcome: SequenceBranch },
): Promise<AccountOpResult<SequenceRowFull>> {
  const before = await getSequenceRow(prisma, spaceId, input.id);
  if (!before) return { ok: false, error: "Sequence not found." };
  if (before.status !== "active" && before.status !== "paused") {
    return {
      ok: false,
      error: "Only a sequence that was approved and has not ended can be answered.",
    };
  }
  if (!before.steps.some((step) => step.condition === input.condition)) {
    return { ok: false, error: "This sequence does not ask that question." };
  }
  await prisma.targetSequence.updateMany({
    where: { id: input.id, spaceId },
    data: { outcomes: { ...outcomesOf(before.outcomes), [input.condition]: input.outcome } },
  });
  await prisma.targetSequenceStep.updateMany({
    where: {
      sequenceId: input.id,
      spaceId,
      status: "pending",
      condition: input.condition,
      branch: { not: input.outcome },
    },
    data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
  });
  const pending = await prisma.targetSequenceStep.count({
    where: { sequenceId: input.id, spaceId, status: "pending" },
  });
  if (pending === 0) {
    await prisma.targetSequence.updateMany({
      where: { id: input.id, spaceId, status: { in: [...LIVE_SEQUENCE_STATUSES] } },
      data: { status: "ended", endedBy: "completed" },
    });
  }
  const after = await getSequenceRow(prisma, spaceId, input.id);
  return after ? { ok: true, value: after } : { ok: false, error: "Sequence not found." };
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

/** Clears a blocked error state on a pending step so the dispatcher schedules and retries it cleanly. */
export async function retrySequenceStep(
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">,
  spaceId: string,
  id: string,
  stepId: string,
): Promise<AccountOpResult<SequenceRowFull>> {
  const before = await getSequenceRow(prisma, spaceId, id);
  if (!before) return { ok: false, error: "Sequence not found." };
  if (before.status === "ended") return { ok: false, error: "This sequence already ended." };
  if (before.account.archivedAt) return { ok: false, error: "Account is archived." };
  const updated = await prisma.targetSequenceStep.updateMany({
    where: { id: stepId, sequenceId: id, spaceId, status: "pending" },
    data: { scheduledAt: null, waitReason: null, waitDetail: null },
  });
  if (updated.count === 0) {
    return { ok: false, error: "Only a pending step can be retried." };
  }
  const after = await getSequenceRow(prisma, spaceId, id);
  return after ? { ok: true, value: after } : { ok: false, error: "Sequence not found." };
}
