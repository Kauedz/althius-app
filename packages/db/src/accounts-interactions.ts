import type {
  CreateInteractionInput,
  Interaction,
  InteractionKind,
  InteractionOrigin,
} from "@althius/contracts";
import {
  CONTACT_HANDLE_KINDS,
  channelOfKind,
  handleKindForChannel,
  INTERACTION_CHANNELS,
  INTERACTION_ORIGINS,
  isUsableAddress,
} from "@althius/contracts";
import type { AccountOpResult } from "./accounts.js";
import type { TargetInteraction as InteractionRow, PrismaClient } from "./client.js";
import { contactAddressesSelect, findContactAddress, saveHandle } from "./contact-handles.js";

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
};

/** Most interactions one account page loads, newest first. */
export const INTERACTION_LIST_LIMIT = 200;

export function toInteractionDto(row: InteractionRow): Interaction {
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
  };
}

/** The interactions of one account of the space, newest first. */
export async function listInteractionRows(
  prisma: Pick<PrismaClient, "targetInteraction">,
  spaceId: string,
  accountId: string,
): Promise<InteractionRow[]> {
  return prisma.targetInteraction.findMany({
    where: { spaceId, accountId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: INTERACTION_LIST_LIMIT,
  });
}

/** An interaction goes on a live account of the space, and its contact must belong to that account. */
export async function createInteraction(
  prisma: Pick<
    PrismaClient,
    "targetAccount" | "targetContact" | "targetInteraction" | "targetSequence"
  > &
    Partial<Pick<PrismaClient, "targetContactHandle">>,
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
      createdByBotId: creator.createdByBotId ?? null,
      createdByUserId: creator.createdByUserId ?? null,
    },
  });
  await stopSequenceFor(prisma, spaceId, input.accountId, input.kind);
  return { ok: true, value: row };
}

/** The kinds of address a touch can have used: its channel's, or for a message with no channel, any of them. */
function addressKinds(input: CreateInteractionInput) {
  const channel = input.channel ?? channelOfKind(input.kind);
  return channel ? [handleKindForChannel(channel)] : [...CONTACT_HANDLE_KINDS];
}

/**
 * A reply pauses the account's active sequence, and the person decides whether to resume it. A meeting means the
 * sequence did its job, so what is still going ends. Other kinds leave it alone, and so does a note, which is no touch.
 */
async function stopSequenceFor(
  prisma: Pick<PrismaClient, "targetSequence">,
  spaceId: string,
  accountId: string,
  kind: InteractionKind,
) {
  if (kind === "email_received" || kind === "message_received") {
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
