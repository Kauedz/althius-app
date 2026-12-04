import { randomUUID } from "node:crypto";
import type { MessagingInboundEvent } from "@althius/adapter-kit";
import type { MatrixReply } from "@althius/adapters";
import { matrixConnectorThreadId, whatsappAddressOf } from "@althius/adapters";
import { senderDecision } from "@althius/core";

export type ConnectorLinkInput = {
  id: string;
  userId: string;
  spaceId: string;
  mode: string;
  loginId: string | null;
  address: string | null;
  statusReactions: boolean;
  allowedSenders: Array<{ kind: string; senderId: string; name: string; readOnly: boolean }>;
};

export type ConnectorInboundMatrix = {
  joinedRooms(userId: string): Promise<string[]>;
  joinedMembers(userId: string, roomId: string): Promise<string[]>;
  roomState(userId: string, roomId: string): Promise<unknown[]>;
  sendReaction(
    userId: string,
    roomId: string,
    eventId: string,
    key: string,
    txnId: string,
  ): Promise<void>;
};

type RoomFacts = { channelId: string | null; channelName: string | null; otherGhosts: number };

const ROOMS_FRESH_MS = 10_000;
const FACTS_FRESH_MS = 60_000;

const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/gu, "");

/** The WhatsApp chat a bridge portal stands for, from the bridge's room state (m.bridge / uk.half-shot.bridge). */
export function bridgeChannelOf(state: unknown[]): { id: string; name: string | null } | null {
  for (const raw of state) {
    const event = raw as { type?: unknown; content?: Record<string, unknown> } | null;
    if (!event || (event.type !== "m.bridge" && event.type !== "uk.half-shot.bridge")) continue;
    const channel = event.content?.channel as { id?: unknown; name?: unknown } | undefined;
    if (typeof channel?.id === "string" && channel.id) {
      return { id: channel.id, name: typeof channel.name === "string" ? channel.name : null };
    }
  }
  return null;
}

/**
 * Routes a Matrix message from a room of a connector-store WhatsApp number to the agent, applying the
 * OpenBot "who can write" rules (packages/core/src/whatsapp-senders.ts, copied from OpenBot).
 * Returns true when the room belongs to a connector link (handled, even if the message is ignored).
 */
export function createConnectorInbound(deps: {
  matrix: ConnectorInboundMatrix;
  matrixUserId: (userId: string, linkId: string) => string;
  loadLinks: () => Promise<ConnectorLinkInput[]>;
  dispatch: (event: MessagingInboundEvent) => Promise<void>;
  pair: (spaceId: string, linkId: string, senderId: string, name: string) => Promise<void>;
  rememberEvent?: (threadId: string, eventId: string, reactions: boolean) => void;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const rooms = new Map<string, { rooms: Set<string>; at: number }>();
  const facts = new Map<string, { facts: RoomFacts; at: number }>();

  const ownsRoom = async (matrixUserId: string, roomId: string) => {
    let cached = rooms.get(matrixUserId);
    if (!cached || now() - cached.at >= ROOMS_FRESH_MS) {
      const joined = await deps.matrix.joinedRooms(matrixUserId).catch(() => null);
      // A failed read keeps the last known rooms instead of dropping the message.
      cached = { rooms: joined ? new Set(joined) : (cached?.rooms ?? new Set()), at: now() };
      rooms.set(matrixUserId, cached);
    }
    return cached.rooms.has(roomId);
  };

  const roomFacts = async (matrixUserId: string, roomId: string, ownNumber: string) => {
    const key = `${matrixUserId}|${roomId}`;
    const cached = facts.get(key);
    if (cached && now() - cached.at < FACTS_FRESH_MS) return cached.facts;
    const channel = bridgeChannelOf(
      await deps.matrix.roomState(matrixUserId, roomId).catch(() => []),
    );
    const members = await deps.matrix.joinedMembers(matrixUserId, roomId).catch(() => []);
    const otherGhosts = members.filter((member) => {
      const id = whatsappAddressOf(member);
      return id !== null && digits(id) !== ownNumber;
    }).length;
    const value = {
      channelId: channel?.id ?? null,
      channelName: channel?.name ?? null,
      otherGhosts,
    };
    facts.set(key, { facts: value, at: now() });
    return value;
  };

  return async (reply: MatrixReply): Promise<boolean> => {
    if (reply.call || reply.audio) return false;
    const links = await deps.loadLinks();
    for (const link of links) {
      const matrixUserId = deps.matrixUserId(link.userId, link.id);
      if (!(await ownsRoom(matrixUserId, reply.roomId))) continue;

      const ownNumber = digits(link.loginId) || digits(link.address);
      const room = await roomFacts(matrixUserId, reply.roomId, ownNumber);
      const senderId = whatsappAddressOf(reply.sender);
      const senderNumber = senderId && /^\d{5,20}$/u.test(senderId) ? senderId : null;
      // The bridge state says what the chat is; without it, more than one other WhatsApp user means a group.
      const isGroup = room.channelId ? room.channelId.endsWith("@g.us") : room.otherGhosts > 1;
      const chatJid = isGroup
        ? (room.channelId ?? "")
        : (room.channelId ?? (senderNumber ? `${senderNumber}@s.whatsapp.net` : ""));

      const contacts = new Map<string, string>();
      const groups = new Set<string>();
      const readOnly = new Set<string>();
      for (const allowed of link.allowedSenders) {
        if (allowed.kind === "group") groups.add(allowed.senderId);
        else contacts.set(allowed.senderId.replace(/@s\.whatsapp\.net$/u, ""), allowed.name);
        if (allowed.readOnly) readOnly.add(allowed.senderId);
      }

      const decision = senderDecision(
        { ownNumber: link.mode === "personal", contacts, groups, readOnly },
        {
          isGroup,
          chatJid,
          authorNumber: senderNumber,
          contactNumber: isGroup ? null : senderNumber,
          isSelfChat: !isGroup && senderNumber !== null && senderNumber === ownNumber,
          fromMe: senderNumber !== null && senderNumber === ownNumber,
        },
      );
      if (decision.type === "pair" && senderNumber) {
        await deps.pair(link.spaceId, link.id, senderNumber, senderNumber);
      }
      if (decision.type !== "allow") return true;

      const threadId = matrixConnectorThreadId(matrixUserId, reply.roomId);
      deps.rememberEvent?.(threadId, reply.eventId, link.statusReactions);
      if (link.statusReactions) {
        await deps.matrix
          .sendReaction(matrixUserId, reply.roomId, reply.eventId, "👀", randomUUID())
          .catch(() => undefined);
      }
      await deps.dispatch({
        type: "message",
        provider: "whatsapp",
        handle: reply.eventId,
        threadId,
        isDirect: !isGroup,
        from: senderNumber ?? senderId ?? "unknown",
        fromLabel: null,
        channelName: isGroup ? room.channelName : null,
        participants: [],
        content: reply.text,
        mediaUrl: null,
      });
      return true;
    }
    return false;
  };
}
