import type {
  AssignInboxThreadInput,
  CreateInteractionInput,
  InboxChannel,
  InboxThreadState,
  Interaction,
  InteractionKind,
  InteractionOrigin,
  MarkInboxThreadReadInput,
} from "@althius/contracts";
import {
  CONTACT_HANDLE_KINDS,
  channelOfKind,
  handleKindForChannel,
  INBOX_CHANNELS,
  INTERACTION_CHANNELS,
  INTERACTION_NOTE_MAX_LENGTH,
  INTERACTION_ORIGINS,
  isUsableAddress,
} from "@althius/contracts";
import type { AccountOpResult } from "./accounts.js";
import { toCallAnalysisDto } from "./call-intelligence.js";
import type {
  InteractionCallAnalysis as CallAnalysisRow,
  InboxThreadState as InboxThreadStateRow,
  TargetInteraction as InteractionRow,
  PrismaClient,
} from "./client.js";
import { contactAddressesSelect, findContactAddress, saveHandle } from "./contact-handles.js";
import { emitFunnelEvent } from "./funnel-events.js";

type Creator = {
  createdByBotId?: string | null;
  createdByUserId?: string | null;
  /** Who wrote it down: a person by hand, a bot, a sequence step or a bridged reply. */
  origin?: InteractionOrigin;
  /**
   * The address is where a message really went or came from (a bridged chat, a send a tool made), so one the contact
   * does not list is kept as it is instead of refused.
   */
  trustAddress?: boolean;
  /** The person reached out, so it counts as their reply even though it is no message (a call they made). */
  reply?: boolean;
  /** A voice message or file that came with it, kept where the bridge stored it. */
  media?: { url: string; type: string; durationMs?: number | null };
  /** The person whose own WhatsApp, LinkedIn or mailbox it went through: only they and the assignee read it. */
  viaUserId?: string | null;
};

/**
 * Which interactions a person may read: what was written down for the whole workspace, and a conversation that went
 * through someone's own WhatsApp, LinkedIn or mailbox only for that person and the account's assignee. Owners and
 * admins of the space follow the same rule.
 */
export function interactionVisibleTo(userId: string) {
  return {
    OR: [{ viaUserId: null }, { viaUserId: userId }, { account: { assignedUserId: userId } }],
  };
}

/** Most interactions one account page loads, newest first. */
export const INTERACTION_LIST_LIMIT = 200;
/** Most interactions the workspace commercial inbox loads across live accounts, newest first. */
export const WORKSPACE_INTERACTION_LIST_LIMIT = 500;

export const INBOX_NO_CONTACT_KEY = "__none__";

export function inboxContactKey(contactId?: string | null): string {
  const trimmed = contactId?.trim();
  return trimmed ? trimmed : INBOX_NO_CONTACT_KEY;
}

type InboxThreadStateRowWithAssignee = InboxThreadStateRow & {
  assignedUser?: { name: string } | null;
};

export function toInboxThreadStateDto(row: InboxThreadStateRowWithAssignee): InboxThreadState {
  const channel: InboxChannel =
    INBOX_CHANNELS.find((candidate) => candidate === row.channel) ?? "email";
  return {
    id: row.id,
    accountId: row.accountId,
    contactId: row.contactId,
    channel,
    assignedUserId: row.assignedUserId,
    assignedUserName: row.assignedUser?.name ?? null,
    lastReadAt: row.lastReadAt ? row.lastReadAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

type InteractionRowWithAuthor = InteractionRow & {
  createdByBot?: { name: string } | null;
  createdByUser?: { name: string } | null;
  callAnalysis?: CallAnalysisRow | null;
};

export function toInteractionDto(row: InteractionRowWithAuthor): Interaction {
  const author = row.createdByBot
    ? { kind: "bot" as const, name: row.createdByBot.name }
    : row.createdByUser
      ? { kind: "user" as const, name: row.createdByUser.name }
      : null;
  return {
    id: row.id,
    accountId: row.accountId,
    contactId: row.contactId,
    kind: row.kind as InteractionKind,
    channel: INTERACTION_CHANNELS.find((channel) => channel === row.channel) ?? null,
    occurredAt: row.occurredAt.toISOString(),
    note: row.note,
    address: row.address ?? null,
    origin: INTERACTION_ORIGINS.find((origin) => origin === row.origin) ?? null,
    author,
    ...(row.mediaUrl && row.mediaType?.startsWith("audio/")
      ? { audio: { durationMs: row.mediaDurationMs ?? null } }
      : {}),
    ...(row.callAnalysis ? { callAnalysis: toCallAnalysisDto(row.callAnalysis) } : {}),
  };
}

/**
 * The interactions the person may read of one account (or across all live accounts of the space when omitted),
 * newest first.
 */
export async function listInteractionRows(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  accountId: string | undefined,
  viewerUserId: string,
): Promise<InteractionRowWithAuthor[]> {
  return prisma.targetInteraction.findMany({
    where: {
      spaceId,
      ...(accountId ? { accountId } : { account: { archivedAt: null } }),
      ...interactionVisibleTo(viewerUserId),
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: accountId ? INTERACTION_LIST_LIMIT : WORKSPACE_INTERACTION_LIST_LIMIT,
    include: {
      createdByBot: { select: { name: true } },
      createdByUser: { select: { name: true } },
      callAnalysis: true,
    },
  });
}

/** Saved read and assignment state for commercial inbox threads in the space. */
export async function listInboxThreadStates(
  prisma: Pick<PrismaClient, "inboxThreadState">,
  spaceId: string,
  accountId?: string,
): Promise<InboxThreadState[]> {
  if (typeof prisma.inboxThreadState?.findMany !== "function") return [];
  const rows = await prisma.inboxThreadState.findMany({
    where: {
      spaceId,
      ...(accountId ? { accountId } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    include: {
      assignedUser: { select: { name: true } },
    },
  });
  return rows.map(toInboxThreadStateDto);
}

/** Marks a commercial inbox thread (account + contact + channel) as read or unread. */
export async function markInboxThreadRead(
  prisma: Pick<PrismaClient, "targetAccount" | "inboxThreadState"> &
    Partial<Pick<PrismaClient, "targetContact" | "replyNotice">>,
  spaceId: string,
  userId: string,
  input: MarkInboxThreadReadInput,
  now: Date = new Date(),
): Promise<AccountOpResult<InboxThreadState>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  const contactId = input.contactId?.trim() || null;
  if (contactId && typeof prisma.targetContact?.findFirst === "function") {
    const contact = await prisma.targetContact.findFirst({
      where: { id: contactId, accountId: input.accountId, spaceId },
      select: { id: true },
    });
    if (!contact) return { ok: false, error: "Contact not found on this account." };
  }
  const contactKey = inboxContactKey(contactId);
  const lastReadAt = input.read ? (input.readThrough ? new Date(input.readThrough) : now) : null;
  const row = await prisma.inboxThreadState.upsert({
    where: {
      spaceId_accountId_contactKey_channel: {
        spaceId,
        accountId: input.accountId,
        contactKey,
        channel: input.channel,
      },
    },
    create: {
      spaceId,
      accountId: input.accountId,
      contactId,
      contactKey,
      channel: input.channel,
      lastReadAt,
    },
    update: {
      contactId,
      lastReadAt,
    },
    include: {
      assignedUser: { select: { name: true } },
    },
  });
  if (input.read && typeof prisma.replyNotice?.updateMany === "function") {
    await prisma.replyNotice.updateMany({
      where: {
        userId,
        spaceId,
        accountId: input.accountId,
        ...(contactId ? { contactId } : {}),
        readAt: null,
      },
      data: { readAt: now },
    });
  }
  return { ok: true, value: toInboxThreadStateDto(row) };
}

/** Assigns or unassigns a commercial inbox thread to a workspace member. */
export async function assignInboxThread(
  prisma: Pick<PrismaClient, "targetAccount" | "inboxThreadState"> &
    Partial<Pick<PrismaClient, "targetContact" | "spaceMember">>,
  spaceId: string,
  input: AssignInboxThreadInput,
): Promise<AccountOpResult<InboxThreadState>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  const contactId = input.contactId?.trim() || null;
  if (contactId && typeof prisma.targetContact?.findFirst === "function") {
    const contact = await prisma.targetContact.findFirst({
      where: { id: contactId, accountId: input.accountId, spaceId },
      select: { id: true },
    });
    if (!contact) return { ok: false, error: "Contact not found on this account." };
  }
  if (input.assignedUserId !== null && typeof prisma.spaceMember?.findFirst === "function") {
    const member = await prisma.spaceMember.findFirst({
      where: { spaceId, userId: input.assignedUserId },
      select: { userId: true },
    });
    if (!member) return { ok: false, error: "Member not found in this workspace." };
  }
  const contactKey = inboxContactKey(contactId);
  const row = await prisma.inboxThreadState.upsert({
    where: {
      spaceId_accountId_contactKey_channel: {
        spaceId,
        accountId: input.accountId,
        contactKey,
        channel: input.channel,
      },
    },
    create: {
      spaceId,
      accountId: input.accountId,
      contactId,
      contactKey,
      channel: input.channel,
      assignedUserId: input.assignedUserId,
    },
    update: {
      contactId,
      assignedUserId: input.assignedUserId,
    },
    include: {
      assignedUser: { select: { name: true } },
    },
  });
  return { ok: true, value: toInboxThreadStateDto(row) };
}

/**
 * Puts a message that came in through a bridge on the other side. Only those: the bridge could not tell who wrote them
 * before it kept the sender, and what a person or a bot wrote down is never second-guessed. Turning a message into the
 * person's does not pause the sequence, since the person decides whether it resumes.
 */
export async function flipBridgedInteraction(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  id: string,
  viewerUserId: string,
): Promise<AccountOpResult<InteractionRow>> {
  const row = await prisma.targetInteraction.findFirst({
    where: { id, spaceId, ...interactionVisibleTo(viewerUserId) },
  });
  if (!row) return { ok: false, error: "Interaction not found." };
  const flipped =
    row.kind === "message_received"
      ? "message_sent"
      : row.kind === "message_sent"
        ? "message_received"
        : null;
  if (row.origin !== "bridge" || !flipped) {
    return { ok: false, error: "Only a message that came in through a bridge can change side." };
  }
  const updated = await prisma.targetInteraction.update({ where: { id }, data: { kind: flipped } });
  return { ok: true, value: updated };
}

/** An interaction goes on a live account of the space, and its contact must belong to that account. */
export async function createInteraction(
  prisma: Pick<
    PrismaClient,
    "targetAccount" | "targetContact" | "targetInteraction" | "targetSequence"
  > &
    Partial<Pick<PrismaClient, "targetContactHandle" | "targetSequenceStep" | "funnelEvent">>,
  spaceId: string,
  input: CreateInteractionInput,
  creator: Creator,
): Promise<AccountOpResult<InteractionRow>> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId },
    select: { id: true, archivedAt: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  if (account.archivedAt) return { ok: false, error: "Account is archived." };
  let address: string | null = null;
  if (input.contactId) {
    const contact = await prisma.targetContact.findFirst({
      where: { id: input.contactId, accountId: input.accountId, spaceId },
      select: { id: true, ...contactAddressesSelect },
    });
    if (!contact) return { ok: false, error: "Contact not found on this account." };
    if (input.address) {
      const kinds = addressKinds(input);
      const found = kinds
        .map((kind) => findContactAddress(contact, kind, input.address ?? ""))
        .find(Boolean);
      if (found) address = found;
      else if (creator.trustAddress) address = input.address;
      else {
        // Only an address that is plainly one kind is kept as one more of the contact's.
        const kind = kinds.length === 1 ? kinds[0] : undefined;
        if (!input.rememberAddress || !kind || !prisma.targetContactHandle) {
          return { ok: false, error: "That address is not one of the contact's." };
        }
        const value = kind === "email" ? input.address.toLowerCase() : input.address;
        if (!isUsableAddress(kind, value))
          return { ok: false, error: "That address is not usable." };
        await saveHandle(
          { targetContactHandle: prisma.targetContactHandle },
          spaceId,
          contact.id,
          kind,
          value,
          null,
          contact.handles.length,
        );
        address = value;
      }
    }
  } else if (input.address) {
    return { ok: false, error: "An address needs the contact it belongs to." };
  }
  const row = await prisma.targetInteraction.create({
    data: {
      spaceId,
      accountId: input.accountId,
      contactId: input.contactId ?? null,
      kind: input.kind,
      channel: input.channel ?? null,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      note: input.note || null,
      address,
      origin: creator.origin ?? null,
      viaUserId: creator.viaUserId ?? null,
      ...(creator.media
        ? {
            mediaUrl: creator.media.url,
            mediaType: creator.media.type,
            mediaDurationMs: creator.media.durationMs ?? null,
          }
        : {}),
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
    },
  });
  await stopSequenceFor(
    prisma,
    spaceId,
    input.accountId,
    creator.reply ? "message_received" : input.kind,
  );
  const isInboundReply =
    input.kind === "email_received" ||
    input.kind === "message_received" ||
    (input.kind === "call" && creator.reply === true);
  if (isInboundReply && row.id) {
    await emitFunnelEvent(prisma, {
      spaceId,
      accountId: input.accountId,
      eventType: "inbound_reply",
      factId: row.id,
      payload: {
        interactionId: row.id,
        interactionKind: input.kind as "email_received" | "message_received" | "call",
        channel: INTERACTION_CHANNELS.find((ch) => ch === row.channel) ?? null,
        contactId: row.contactId,
        origin: INTERACTION_ORIGINS.find((orig) => orig === row.origin) ?? null,
        preview: row.note ? row.note.slice(0, 200) : null,
      },
      occurredAt: row.occurredAt.toISOString(),
    });
  } else if (input.kind === "meeting" && creator.origin !== "booking" && row.id) {
    await emitFunnelEvent(prisma, {
      spaceId,
      accountId: input.accountId,
      eventType: "meeting_logged",
      factId: row.id,
      payload: {
        interactionId: row.id,
        contactId: row.contactId,
        channel: INTERACTION_CHANNELS.find((ch) => ch === row.channel) ?? null,
        occurredAt: row.occurredAt.toISOString(),
        note: row.note ? row.note.slice(0, 200) : null,
      },
      occurredAt: row.occurredAt.toISOString(),
    });
  }
  return { ok: true, value: row };
}

/** The kinds of address a touch can have used: its channel's, or for a message with no channel, any of them. */
function addressKinds(input: CreateInteractionInput) {
  const channel = input.channel ?? channelOfKind(input.kind);
  return channel ? [handleKindForChannel(channel)] : [...CONTACT_HANDLE_KINDS];
}

/**
 * Resolves `replied` branches automatically when an inbound reply lands on a branched sequence, keeping the `yes`
 * branch active; sequences without pending `replied` `yes` steps pause for a person to review. A booked meeting ends
 * every live sequence.
 */
async function stopSequenceFor(
  prisma: Pick<PrismaClient, "targetSequence"> & Partial<Pick<PrismaClient, "targetSequenceStep">>,
  spaceId: string,
  accountId: string,
  kind: InteractionKind,
) {
  if (kind === "email_received" || kind === "message_received") {
    if (typeof prisma.targetSequence.findMany === "function" && prisma.targetSequenceStep) {
      const active = await prisma.targetSequence.findMany({
        where: { accountId, spaceId, status: "active" },
        select: {
          id: true,
          outcomes: true,
          steps: {
            select: { status: true, condition: true, branch: true },
          },
        },
      });
      const linearIds: string[] = [];
      for (const seq of active) {
        const outcomes =
          seq.outcomes && typeof seq.outcomes === "object" && !Array.isArray(seq.outcomes)
            ? (seq.outcomes as Record<string, string>)
            : {};
        const hasPendingYesReplied = seq.steps.some(
          (s) =>
            s.status === "pending" && s.condition === "replied" && (s.branch ?? "yes") === "yes",
        );
        if (hasPendingYesReplied && outcomes.replied === undefined) {
          await prisma.targetSequenceStep.updateMany({
            where: {
              sequenceId: seq.id,
              spaceId,
              status: "pending",
              condition: "replied",
              branch: "no",
            },
            data: { status: "skipped", scheduledAt: null, waitReason: null, waitDetail: null },
          });
          await prisma.targetSequence.updateMany({
            where: { id: seq.id, spaceId, status: "active" },
            data: { outcomes: { ...outcomes, replied: "yes" } },
          });
        } else {
          linearIds.push(seq.id);
        }
      }
      if (linearIds.length > 0) {
        await prisma.targetSequence.updateMany({
          where: { id: { in: linearIds }, accountId, spaceId, status: "active" },
          data: { status: "paused", pauseReason: "replied" },
        });
      }
      return;
    }
    await prisma.targetSequence.updateMany({
      where: { accountId, spaceId, status: "active" },
      data: { status: "paused", pauseReason: "replied" },
    });
  } else if (kind === "meeting") {
    await prisma.targetSequence.updateMany({
      where: { accountId, spaceId, status: { in: ["active", "paused"] } },
      data: { status: "ended", endedBy: "meeting" },
    });
  }
}

/** Writes what a voice message said, once it is transcribed, as the interaction's text. */
export async function setInteractionTranscript(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  id: string,
  text: string,
): Promise<void> {
  await prisma.targetInteraction.updateMany({
    where: { id, spaceId, note: null },
    data: { note: text.trim().slice(0, INTERACTION_NOTE_MAX_LENGTH) || null },
  });
}

/** Where an interaction's voice message is kept, when it has one in the space the person may read. */
export async function interactionAudio(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  id: string,
  viewerUserId: string,
): Promise<{ url: string; type: string } | null> {
  const row = await prisma.targetInteraction.findFirst({
    where: { id, spaceId, ...interactionVisibleTo(viewerUserId) },
    select: { mediaUrl: true, mediaType: true },
  });
  return row?.mediaUrl && row.mediaType?.startsWith("audio/")
    ? { url: row.mediaUrl, type: row.mediaType }
    : null;
}
