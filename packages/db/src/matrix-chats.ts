import { INTERACTION_CHANNELS, type InteractionChannel } from "@althius/contracts";
import { createInteraction } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";
import { createReplyNotices } from "./reply-notices.js";
import { recordProbeReply } from "./signal-probes.js";

type ChatDb = Pick<PrismaClient, "matrixChat">;
type ReplyDb = ChatDb &
  Pick<
    PrismaClient,
    | "senderAccount"
    | "matrixEventSeen"
    | "targetAccount"
    | "targetContact"
    | "targetInteraction"
    | "targetSequence"
    | "signalProbe"
  > &
  Partial<Pick<PrismaClient, "replyNotice" | "contactWatch" | "spaceMember">>;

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
    /** The other person's Matrix user, when the bridge named it. */
    personMxid?: string | null;
  },
): Promise<void> {
  const probeId = chat.probeId ?? null;
  const channel = chat.channel ?? null;
  const address = chat.address ?? null;
  const personMxid = chat.personMxid ?? null;
  await prisma.matrixChat.upsert({
    where: { roomId: chat.roomId },
    create: { ...chat, probeId, channel, address, personMxid },
    update: {
      userId: chat.userId,
      accountId: chat.accountId,
      contactId: chat.contactId,
      probeId,
      channel,
      address,
      // A room opened again without the name keeps the one it had.
      ...(personMxid ? { personMxid } : {}),
    },
  });
}

const digitsOf = (value: string) => value.replace(/\D/g, "");

/** The id a bridge gives its user for a WhatsApp number, like `@whatsapp_5511999990000:server`. */
const whatsappIdOf = (sender: string) => /^@whatsapp_([^:]+):/.exec(sender)?.[1] ?? null;

/** Extracts the bridge network id from a ghost MXID like `@linkedin_alice:server`. */
const bridgeUserIdOf = (sender: string, channel: string) => {
  const match = new RegExp(`^@${channel}_([^:]+):`, "i").exec(sender);
  return match?.[1] ?? null;
};

/** Strips Brazil DDI (55) and compares exact match or optional 9th-digit variation on the same DDD. */
export function samePhoneDigits(aRaw: string, bRaw: string): boolean {
  const a = digitsOf(aRaw);
  const b = digitsOf(bRaw);
  if (!a || !b) return false;
  if (a === b) return true;
  const strip55 = (digits: string) =>
    digits.length >= 12 && digits.startsWith("55") ? digits.slice(2) : digits;
  const na = strip55(a);
  const nb = strip55(b);
  if (na === nb) return true;
  // Brazil mobile numbers may appear with (11 digits) or without (10 digits) the leading 9 after the 2-digit DDD.
  const withoutNinth = (digits: string) =>
    digits.length === 11 && digits[2] === "9" ? `${digits.slice(0, 2)}${digits.slice(3)}` : digits;
  return na.length >= 10 && nb.length >= 10 && withoutNinth(na) === withoutNinth(nb);
}

/**
 * Who wrote a message in a chat's room: the other person, or the account's owner (typing on their phone or another
 * client, which the bridge shows as another user of the room). Checks `personMxid`, then the contact's address, then
 * the owner's own connected login on that channel. Falls back to `"person"` only when nothing matches.
 */
export async function whoWrote(
  prisma: Pick<PrismaClient, "matrixChat" | "senderAccount">,
  chat: {
    id: string;
    spaceId: string;
    userId: string;
    channel: string | null;
    address: string | null;
    personMxid: string | null;
  },
  sender: string,
): Promise<"person" | "owner"> {
  if (chat.personMxid) return sender === chat.personMxid ? "person" : "owner";
  if (chat.channel === "whatsapp") {
    const id = whatsappIdOf(sender);
    const number = id ? digitsOf(id) : "";
    if (number && chat.address && samePhoneDigits(chat.address, number)) {
      await prisma.matrixChat
        .update({ where: { id: chat.id }, data: { personMxid: sender } })
        .catch(() => undefined);
      return "person";
    }
  }
  if (chat.channel && chat.channel !== "email") {
    const login = await prisma.senderAccount.findFirst({
      where: {
        spaceId: chat.spaceId,
        userId: chat.userId,
        channel: chat.channel,
        status: "connected",
      },
      select: { matrixLoginId: true },
    });
    if (login?.matrixLoginId) {
      if (chat.channel === "whatsapp") {
        const number = digitsOf(whatsappIdOf(sender) ?? "");
        if (number && samePhoneDigits(login.matrixLoginId, number)) return "owner";
      }
      const bridgeId = bridgeUserIdOf(sender, chat.channel);
      if (
        sender === login.matrixLoginId ||
        (bridgeId !== null && bridgeId.toLowerCase() === login.matrixLoginId.toLowerCase())
      ) {
        return "owner";
      }
    }
  }
  return "person";
}

/**
 * A message that came in from someone in a room Althius opened. It goes on the account's history as a reply, which
 * pauses the account's running sequence. A reply in a hidden-customer test's room is the test's: it is kept on the
 * test, is no prospect's reply and pauses nothing. A room Althius did not open is not ours to read, and an event
 * already handled (the server may deliver it twice) is skipped. Needs a client that sees every space.
 */
export async function recordMatrixReply(
  prisma: ReplyDb,
  reply: {
    roomId: string;
    eventId: string;
    text: string;
    sender?: string;
    call?: true;
    audio?: { url: string; mimeType: string; durationMs: number | null };
  },
  now: Date = new Date(),
  hooks: {
    /** A voice message was recorded: the caller fetches and transcribes it, off the homeserver's request. */
    onAudio?: (audio: {
      interactionId: string;
      spaceId: string;
      userId: string;
      url: string;
      mimeType: string;
    }) => void;
    /** A person's inbound message (text or voice note) was recorded: triggers matching automations. */
    onInboundMessage?: (inbound: {
      interactionId: string;
      spaceId: string;
      userId: string;
      accountId: string;
      contactId: string | null;
      roomId: string;
      channel: string | null;
      address: string | null;
      sender: string;
      text: string;
      audio?: { url: string; mimeType: string; durationMs: number | null };
    }) => void;
  } = {},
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
    // A test hears back in writing; a call or a voice message in its room is no answer to grade.
    if (reply.call || reply.audio) return "ignored";
    return (await recordProbeReply(prisma, chat.probeId, reply.text, now)) === "recorded"
      ? "probe"
      : "ignored";
  }
  const channel = INTERACTION_CHANNELS.find((known) => known === chat.channel);
  const who = reply.sender ? await whoWrote(prisma, chat, reply.sender) : "person";
  const result = await createInteraction(
    prisma,
    chat.spaceId,
    {
      accountId: chat.accountId,
      ...(chat.contactId ? { contactId: chat.contactId } : {}),
      // A call is shown as a call in the reader's language, so the bridge's English notice is not kept as its text.
      kind: reply.call ? "call" : who === "person" ? "message_received" : "message_sent",
      ...(channel ? { channel } : {}),
      ...(chat.contactId && chat.address ? { address: chat.address } : {}),
      // A voice message gets its text once transcribed; the file name the bridge gives is no text.
      ...(reply.call || reply.audio ? {} : { note: reply.text.trim().slice(0, REPLY_NOTE_LENGTH) }),
    },
    {
      origin: "bridge",
      trustAddress: true,
      // The chat is on the person's own WhatsApp or LinkedIn: only they and the account's assignee read it.
      viaUserId: chat.userId,
      ...(reply.call && who === "person" ? { reply: true } : {}),
      ...(reply.audio
        ? {
            media: {
              url: reply.audio.url,
              type: reply.audio.mimeType,
              durationMs: reply.audio.durationMs,
            },
          }
        : {}),
      // What the owner wrote on their phone is theirs, so it is kept as theirs.
      ...(who === "owner" ? { createdByUserId: chat.userId } : {}),
    },
  );
  if (!result.ok) return "ignored";
  if (reply.audio) {
    hooks.onAudio?.({
      interactionId: result.value.id,
      spaceId: chat.spaceId,
      userId: chat.userId,
      url: reply.audio.url,
      mimeType: reply.audio.mimeType,
    });
  }
  if (who === "person" && !reply.call) {
    hooks.onInboundMessage?.({
      interactionId: result.value.id,
      spaceId: chat.spaceId,
      userId: chat.userId,
      accountId: chat.accountId,
      contactId: chat.contactId,
      roomId: reply.roomId,
      channel: chat.channel,
      address: chat.address,
      sender: reply.sender ?? "",
      text: reply.audio ? "" : reply.text,
      ...(reply.audio ? { audio: reply.audio } : {}),
    });
  }
  // The people who follow this contact hear of what the person sent; what the owner wrote is no news to them.
  if (who === "person" && prisma.replyNotice && prisma.contactWatch && prisma.spaceMember) {
    await createReplyNotices(
      {
        replyNotice: prisma.replyNotice,
        contactWatch: prisma.contactWatch,
        targetAccount: prisma.targetAccount,
        spaceMember: prisma.spaceMember,
      },
      result.value,
    );
  }
  return "recorded";
}
