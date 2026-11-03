import { createInteraction } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";

type ChatDb = Pick<PrismaClient, "matrixChat">;
type ReplyDb = ChatDb &
  Pick<
    PrismaClient,
    "matrixEventSeen" | "targetAccount" | "targetContact" | "targetInteraction" | "targetSequence"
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
  },
): Promise<void> {
  await prisma.matrixChat.upsert({
    where: { roomId: chat.roomId },
    create: chat,
    update: { userId: chat.userId, accountId: chat.accountId, contactId: chat.contactId },
  });
}

/**
 * A message that came in from someone in a room Althius opened. It goes on the account's history as a reply, which
 * pauses the account's running sequence. A room Althius did not open is not ours to read, and an event already
 * handled (the server may deliver it twice) is skipped. Needs a client that sees every space.
 */
export async function recordMatrixReply(
  prisma: ReplyDb,
  reply: { roomId: string; eventId: string; text: string },
): Promise<"recorded" | "unknown_room" | "duplicate" | "ignored"> {
  const chat = await prisma.matrixChat.findUnique({ where: { roomId: reply.roomId } });
  if (!chat) return "unknown_room";
  try {
    await prisma.matrixEventSeen.create({ data: { eventId: reply.eventId } });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2002") return "duplicate";
    throw error;
  }
  const result = await createInteraction(
    prisma,
    chat.spaceId,
    {
      accountId: chat.accountId,
      ...(chat.contactId ? { contactId: chat.contactId } : {}),
      kind: "message_received",
      note: reply.text.trim().slice(0, REPLY_NOTE_LENGTH),
    },
    {},
  );
  return result.ok ? "recorded" : "ignored";
}
