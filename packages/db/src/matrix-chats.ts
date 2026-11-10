import { INTERACTION_CHANNELS, type InteractionChannel } from "@althius/contracts";
import { createInteraction } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";
import { recordProbeReply } from "./signal-probes.js";

type ChatDb = Pick<PrismaClient, "matrixChat">;
type ReplyDb = ChatDb &
  Pick<
    PrismaClient,
    | "matrixEventSeen"
    | "targetAccount"
    | "targetContact"
    | "targetInteraction"
    | "targetSequence"
    | "signalProbe"
  >;

/** The longest part of a reply kept on the account's history. */
export const REPLY_NOTE_LENGTH = 300;

/** Remembers the room a bridge opened for someone, so a reply in it is found for its account and contact. */
export async function rememberMatrixChat(
  prisma: ChatDb,
  chat: {
    spaceId: string;
    userId: string;
    accountId: string;
    contactId: string | null;
    roomId: string;
    /** Set for a hidden-customer test: its replies go to the test. */
    probeId?: string | null;
    /** The channel the room talks on and the person's address there, so a reply is recorded with them. */
    channel?: InteractionChannel | null;
    address?: string | null;
  },
): Promise<void> {
  const probeId = chat.probeId ?? null;
  const channel = chat.channel ?? null;
  const address = chat.address ?? null;
  await prisma.matrixChat.upsert({
    where: { roomId: chat.roomId },
    create: { ...chat, probeId, channel, address },
    update: {
      userId: chat.userId,
      accountId: chat.accountId,
      contactId: chat.contactId,
      probeId,
      channel,
      address,
    },
  });
}

/**
 * A message that came in from someone in a room Althius opened. It goes on the account's history as a reply, which
 * pauses the account's running sequence. A reply in a hidden-customer test's room is the test's: it is kept on the
 * test, is no prospect's reply and pauses nothing. A room Althius did not open is not ours to read, and an event
 * already handled (the server may deliver it twice) is skipped. Needs a client that sees every space.
 */
export async function recordMatrixReply(
  prisma: ReplyDb,
  reply: { roomId: string; eventId: string; text: string },
  now: Date = new Date(),
): Promise<"recorded" | "probe" | "unknown_room" | "duplicate" | "ignored"> {
  const chat = await prisma.matrixChat.findUnique({ where: { roomId: reply.roomId } });
  if (!chat) return "unknown_room";
  try {
    await prisma.matrixEventSeen.create({ data: { eventId: reply.eventId } });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2002") return "duplicate";
    throw error;
  }
  if (chat.probeId) {
    return (await recordProbeReply(prisma, chat.probeId, reply.text, now)) === "recorded"
      ? "probe"
      : "ignored";
  }
  const channel = INTERACTION_CHANNELS.find((known) => known === chat.channel);
  const result = await createInteraction(
    prisma,
    chat.spaceId,
    {
      accountId: chat.accountId,
      ...(chat.contactId ? { contactId: chat.contactId } : {}),
      kind: "message_received",
      ...(channel ? { channel } : {}),
      ...(chat.contactId && chat.address ? { address: chat.address } : {}),
      note: reply.text.trim().slice(0, REPLY_NOTE_LENGTH),
    },
    { origin: "bridge", trustAddress: true },
  );
  return result.ok ? "recorded" : "ignored";
}
