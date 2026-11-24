import type {
  FunnelEventType,
  LinkedinKind,
  ListProspectDraftsInput,
  ProspectDraftMode,
  ProspectDraftStatus,
  ProspectReplyDraft,
  SequenceChannel,
  UpdateProspectDraftInput,
} from "@althius/contracts";
import {
  FUNNEL_EVENT_TYPES,
  LINKEDIN_KINDS,
  PROSPECT_DRAFT_MODES,
  PROSPECT_DRAFT_STATUSES,
  SEQUENCE_CHANNELS,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";

const DEFAULT_DRAFT_LIST_LIMIT = 50;
const MAX_DRAFT_LIST_LIMIT = 100;

export const PROSPECT_DRAFT_NO_CHANNEL_KEY = "__none__";

export function prospectChannelKey(channel: SequenceChannel | null | undefined): string {
  return channel ?? PROSPECT_DRAFT_NO_CHANNEL_KEY;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

function coerceEventType(value: string): FunnelEventType {
  return (FUNNEL_EVENT_TYPES as readonly string[]).includes(value)
    ? (value as FunnelEventType)
    : "inbound_reply";
}

function coerceMode(value: string): ProspectDraftMode {
  return (PROSPECT_DRAFT_MODES as readonly string[]).includes(value)
    ? (value as ProspectDraftMode)
    : "suggest";
}

function coerceStatus(value: string): ProspectDraftStatus {
  return (PROSPECT_DRAFT_STATUSES as readonly string[]).includes(value)
    ? (value as ProspectDraftStatus)
    : "pending";
}

function coerceChannel(value: string | null | undefined): SequenceChannel | null {
  if (!value) return null;
  return (SEQUENCE_CHANNELS as readonly string[]).includes(value)
    ? (value as SequenceChannel)
    : null;
}

function coerceLinkedinKind(value: string | null | undefined): LinkedinKind {
  if (!value) return "message";
  return (LINKEDIN_KINDS as readonly string[]).includes(value)
    ? (value as LinkedinKind)
    : "message";
}

function coerceAutoReviewDecision(
  value: string | null | undefined,
): "pass" | "ask" | "error" | null {
  return value === "pass" || value === "ask" || value === "error" ? value : null;
}

const DRAFT_INCLUDE = {
  account: { select: { name: true, domain: true } },
  contact: { select: { name: true } },
  bot: { select: { name: true } },
  routine: { select: { name: true } },
  senderUser: { select: { name: true } },
  approvedByUser: { select: { name: true } },
} as const;

export interface ProspectDraftRow {
  id: string;
  spaceId: string;
  accountId: string;
  contactId: string | null;
  botId: string;
  routineId: string | null;
  funnelEventId: string | null;
  eventType: string;
  mode: string;
  status: string;
  channel: string | null;
  linkedinKind: string;
  recipientName: string | null;
  recipientAddress: string | null;
  hasSenderAccount: boolean;
  subject: string | null;
  body: string;
  originalBody: string;
  contextSummary: string | null;
  missingDataNote: string | null;
  autoReviewDecision: string | null;
  autoReviewReason: string | null;
  usedModel: boolean;
  modelProvider: string | null;
  modelId: string | null;
  senderUserId: string | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  rejectedByUserId: string | null;
  rejectedAt: Date | null;
  sentAt: Date | null;
  interactionId: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  account?: { name: string; domain: string | null } | null;
  contact?: { name: string } | null;
  bot?: { name: string } | null;
  routine?: { name: string } | null;
  senderUser?: { name: string } | null;
  approvedByUser?: { name: string } | null;
}

export function toProspectDraftDto(row: ProspectDraftRow): ProspectReplyDraft {
  return {
    id: row.id,
    spaceId: row.spaceId,
    accountId: row.accountId,
    accountName: row.account?.name ?? "",
    accountDomain: row.account?.domain ?? null,
    contactId: row.contactId,
    contactName: row.contact?.name ?? row.recipientName ?? null,
    botId: row.botId,
    botName: row.bot?.name ?? "",
    routineId: row.routineId,
    routineName: row.routine?.name ?? null,
    funnelEventId: row.funnelEventId,
    eventType: coerceEventType(row.eventType),
    mode: coerceMode(row.mode),
    status: coerceStatus(row.status),
    channel: coerceChannel(row.channel),
    linkedinKind: coerceLinkedinKind(row.linkedinKind),
    recipientName: row.recipientName,
    recipientAddress: row.recipientAddress,
    hasSenderAccount: row.hasSenderAccount,
    subject: row.subject,
    body: row.body,
    originalBody: row.originalBody,
    contextSummary: row.contextSummary,
    missingDataNote: row.missingDataNote,
    autoReviewDecision: coerceAutoReviewDecision(row.autoReviewDecision),
    autoReviewReason: row.autoReviewReason,
    usedModel: row.usedModel,
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    senderUserId: row.senderUserId,
    senderUserName: row.senderUser?.name ?? null,
    approvedByUserId: row.approvedByUserId,
    approvedByUserName: row.approvedByUser?.name ?? null,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    rejectedByUserId: row.rejectedByUserId,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    interactionId: row.interactionId,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Checks whether an open (`pending` or `sending`) prospect draft already exists for
 * `(spaceId, accountId, channel)` so the runner never stacks drafts or double-sends.
 */
export async function hasOpenProspectDraft(
  prisma: Partial<Pick<PrismaClient, "prospectReplyDraft">>,
  input: {
    spaceId: string;
    accountId: string;
    channel: SequenceChannel | null;
  },
): Promise<boolean> {
  if (typeof prisma.prospectReplyDraft?.findFirst !== "function") return false;
  const row = await prisma.prospectReplyDraft.findFirst({
    where: {
      spaceId: input.spaceId,
      accountId: input.accountId,
      channelKey: prospectChannelKey(input.channel),
      status: { in: ["pending", "sending"] },
    },
    select: { id: true },
  });
  return Boolean(row);
}

export interface CreateProspectDraftInput {
  spaceId: string;
  accountId: string;
  contactId?: string | null;
  botId: string;
  routineId?: string | null;
  funnelEventId?: string | null;
  eventType: FunnelEventType;
  idempotencyKey: string;
  mode: ProspectDraftMode;
  status: ProspectDraftStatus;
  channel: SequenceChannel | null;
  linkedinKind?: LinkedinKind;
  recipientName?: string | null;
  recipientAddress?: string | null;
  hasSenderAccount: boolean;
  subject?: string | null;
  body: string;
  contextSummary?: string | null;
  missingDataNote?: string | null;
  autoReviewDecision?: "pass" | "ask" | "error" | null;
  autoReviewReason?: string | null;
  usedModel: boolean;
  modelProvider?: string | null;
  modelId?: string | null;
  senderUserId?: string | null;
  errorMessage?: string | null;
}

export async function createProspectDraft(
  prisma: Pick<PrismaClient, "prospectReplyDraft">,
  input: CreateProspectDraftInput,
): Promise<{ created: true; draft: ProspectReplyDraft } | { created: false; duplicate: true }> {
  try {
    const row = await prisma.prospectReplyDraft.create({
      data: {
        spaceId: input.spaceId,
        accountId: input.accountId,
        contactId: input.contactId ?? null,
        botId: input.botId,
        routineId: input.routineId ?? null,
        funnelEventId: input.funnelEventId ?? null,
        eventType: input.eventType,
        idempotencyKey: input.idempotencyKey,
        mode: input.mode,
        status: input.status,
        channel: input.channel,
        channelKey: prospectChannelKey(input.channel),
        linkedinKind: input.linkedinKind ?? "message",
        recipientName: input.recipientName ?? null,
        recipientAddress: input.recipientAddress ?? null,
        hasSenderAccount: input.hasSenderAccount,
        subject: input.subject ?? null,
        body: input.body,
        originalBody: input.body,
        contextSummary: input.contextSummary ?? null,
        missingDataNote: input.missingDataNote ?? null,
        autoReviewDecision: input.autoReviewDecision ?? null,
        autoReviewReason: input.autoReviewReason ?? null,
        usedModel: input.usedModel,
        modelProvider: input.modelProvider ?? null,
        modelId: input.modelId ?? null,
        senderUserId: input.senderUserId ?? null,
        errorMessage: input.errorMessage ?? null,
      },
      include: DRAFT_INCLUDE,
    });
    return { created: true, draft: toProspectDraftDto(row as unknown as ProspectDraftRow) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { created: false, duplicate: true };
    }
    throw error;
  }
}

export async function listProspectDrafts(
  prisma: Partial<Pick<PrismaClient, "prospectReplyDraft">>,
  spaceId: string,
  filter: ListProspectDraftsInput = {},
): Promise<ProspectReplyDraft[]> {
  if (typeof prisma.prospectReplyDraft?.findMany !== "function") return [];
  const take = Math.min(filter.limit ?? DEFAULT_DRAFT_LIST_LIMIT, MAX_DRAFT_LIST_LIMIT);
  const rows = await prisma.prospectReplyDraft.findMany({
    where: {
      spaceId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.mode ? { mode: filter.mode } : {}),
      ...(filter.accountId ? { accountId: filter.accountId } : {}),
    },
    include: DRAFT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
  return rows.map((row) => toProspectDraftDto(row as unknown as ProspectDraftRow));
}

export async function getProspectDraft(
  prisma: Pick<PrismaClient, "prospectReplyDraft">,
  spaceId: string,
  id: string,
): Promise<ProspectReplyDraft | null> {
  const row = await prisma.prospectReplyDraft.findFirst({
    where: { id, spaceId },
    include: DRAFT_INCLUDE,
  });
  return row ? toProspectDraftDto(row as unknown as ProspectDraftRow) : null;
}

export async function updateProspectDraft(
  prisma: Pick<PrismaClient, "prospectReplyDraft">,
  spaceId: string,
  input: UpdateProspectDraftInput,
): Promise<{ ok: true; draft: ProspectReplyDraft } | { ok: false; error: string }> {
  const existing = await prisma.prospectReplyDraft.findFirst({
    where: { id: input.id, spaceId },
    select: { id: true, status: true },
  });
  if (!existing) return { ok: false, error: "Draft not found." };
  if (existing.status !== "pending") {
    return { ok: false, error: "Only pending drafts can be edited." };
  }
  const updated = await prisma.prospectReplyDraft.update({
    where: { id: input.id },
    data: {
      ...(input.subject !== undefined ? { subject: input.subject } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
    },
    include: DRAFT_INCLUDE,
  });
  return { ok: true, draft: toProspectDraftDto(updated as unknown as ProspectDraftRow) };
}

/** Atomically transitions a draft from `pending` to `sending` so concurrent clicks never double-send. */
export async function claimProspectDraftForSend(
  prisma: Pick<PrismaClient, "prospectReplyDraft">,
  spaceId: string,
  id: string,
  edits?: { subject?: string | null | undefined; body?: string | undefined },
): Promise<boolean> {
  const result = await prisma.prospectReplyDraft.updateMany({
    where: { id, spaceId, status: "pending" },
    data: {
      status: "sending",
      errorMessage: null,
      ...(edits?.subject !== undefined ? { subject: edits.subject } : {}),
      ...(edits?.body !== undefined ? { body: edits.body } : {}),
    },
  });
  return result.count === 1;
}

export async function completeProspectDraftSend(
  prisma: Pick<PrismaClient, "prospectReplyDraft"> &
    Partial<Pick<PrismaClient, "funnelTriggerRun">>,
  spaceId: string,
  id: string,
  input: {
    senderUserId: string;
    approvedByUserId?: string | null;
    approvedAt?: Date | null;
    sentAt: Date;
    interactionId: string | null;
    subject?: string | null;
    body?: string;
  },
): Promise<ProspectReplyDraft> {
  await prisma.prospectReplyDraft.updateMany({
    where: { id, spaceId, status: "sending" },
    data: {
      status: "sent",
      senderUserId: input.senderUserId,
      ...(input.approvedByUserId !== undefined ? { approvedByUserId: input.approvedByUserId } : {}),
      ...(input.approvedAt !== undefined ? { approvedAt: input.approvedAt } : {}),
      sentAt: input.sentAt,
      interactionId: input.interactionId,
      hasSenderAccount: true,
      errorMessage: null,
      ...(input.subject !== undefined ? { subject: input.subject } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
    },
  });
  if (typeof prisma.funnelTriggerRun?.updateMany === "function") {
    await prisma.funnelTriggerRun
      .updateMany({
        where: { spaceId, prospectDraftId: id, status: "awaiting_approval" },
        data: { status: "succeeded" },
      })
      .catch(() => undefined);
  }
  const current = await getProspectDraft(prisma, spaceId, id);
  if (!current) throw new Error("Draft not found.");
  return current;
}

/** Reverts a cleanly refused send back to `pending` (nothing went out to the prospect). */
export async function revertProspectDraftToPending(
  prisma: Pick<PrismaClient, "prospectReplyDraft">,
  spaceId: string,
  id: string,
  input: {
    errorMessage: string;
    hasSenderAccount?: boolean;
    mode?: ProspectDraftMode;
  },
): Promise<ProspectReplyDraft | null> {
  await prisma.prospectReplyDraft.updateMany({
    where: { id, spaceId, status: "sending" },
    data: {
      status: "pending",
      errorMessage: input.errorMessage,
      ...(input.hasSenderAccount !== undefined ? { hasSenderAccount: input.hasSenderAccount } : {}),
      ...(input.mode !== undefined ? { mode: input.mode } : {}),
    },
  });
  return getProspectDraft(prisma, spaceId, id);
}

export async function failProspectDraft(
  prisma: Pick<PrismaClient, "prospectReplyDraft"> &
    Partial<Pick<PrismaClient, "funnelTriggerRun">>,
  spaceId: string,
  id: string,
  errorMessage: string,
): Promise<ProspectReplyDraft | null> {
  await prisma.prospectReplyDraft.updateMany({
    where: { id, spaceId },
    data: { status: "failed", errorMessage },
  });
  if (typeof prisma.funnelTriggerRun?.updateMany === "function") {
    await prisma.funnelTriggerRun
      .updateMany({
        where: { spaceId, prospectDraftId: id, status: "awaiting_approval" },
        data: { status: "failed", reason: errorMessage.slice(0, 180) },
      })
      .catch(() => undefined);
  }
  return getProspectDraft(prisma, spaceId, id);
}

export async function rejectProspectDraft(
  prisma: Pick<PrismaClient, "prospectReplyDraft"> &
    Partial<Pick<PrismaClient, "funnelTriggerRun">>,
  spaceId: string,
  id: string,
  input: { userId: string; reason?: string | undefined; now?: Date },
): Promise<{ ok: true; draft: ProspectReplyDraft } | { ok: false; error: string }> {
  const now = input.now ?? new Date();
  const claimed = await prisma.prospectReplyDraft.updateMany({
    where: { id, spaceId, status: "pending" },
    data: {
      status: "rejected",
      rejectedByUserId: input.userId,
      rejectedAt: now,
      errorMessage: input.reason?.trim() || null,
    },
  });
  if (claimed.count !== 1) {
    const existing = await prisma.prospectReplyDraft.findFirst({
      where: { id, spaceId },
      select: { id: true, status: true },
    });
    if (!existing) return { ok: false, error: "Draft not found." };
    return { ok: false, error: "Only pending drafts can be rejected." };
  }
  if (typeof prisma.funnelTriggerRun?.updateMany === "function") {
    await prisma.funnelTriggerRun
      .updateMany({
        where: { spaceId, prospectDraftId: id, status: "awaiting_approval" },
        data: { status: "ignored_filter", reason: "draft_rejected" },
      })
      .catch(() => undefined);
  }
  const updated = await getProspectDraft(prisma, spaceId, id);
  if (!updated) return { ok: false, error: "Draft not found." };
  return { ok: true, draft: updated };
}
