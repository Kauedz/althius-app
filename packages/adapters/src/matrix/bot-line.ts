import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  AdapterDescriptor,
  MessagingInboundEvent,
  MessagingPlatformDescriptor,
  MessagingSendRequest,
  MessagingSendResult,
  MessagingSurface,
} from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { whatsappLineLogin } from "@althius/db";
import { getLogger } from "@althius/logging";
import type { MatrixLineInbound, MatrixReply } from "./appservice.js";
import type { MatrixClient } from "./client.js";

/**
 * The Matrix user behind the deployment's WhatsApp line: one for the whole deployment, apart from every person's own
 * WhatsApp, so the bot's conversations never mix with anyone's sequences.
 */
export const MATRIX_LINE_USER = "whatsapp-line";

const PROVIDER = "whatsapp";
/** How long the line's rooms are trusted before they are asked of the server again. */
const ROOMS_FRESH_MS = 10_000;

const threadOf = (roomId: string) => `${PROVIDER}:${encodeURIComponent(roomId)}`;
// Starts with "whatsapp:" so the combined messaging surface routes replies to this Matrix surface.
export const matrixConnectorThreadId = (userId: string, roomId: string) =>
  `${PROVIDER}:connector:${encodeURIComponent(userId)}:${encodeURIComponent(roomId)}`;
const roomOf = (threadId: string) =>
  threadId.startsWith(`${PROVIDER}:`)
    ? decodeURIComponent(threadId.slice(PROVIDER.length + 1))
    : null;
const connectorRoomOf = (threadId: string) => {
  const match = /^whatsapp:connector:([^:]+):(.+)$/u.exec(threadId);
  if (!match) return null;
  try {
    return { userId: decodeURIComponent(match[1]!), roomId: decodeURIComponent(match[2]!) };
  } catch {
    return null;
  }
};

/** The person's address on WhatsApp, from the bridge's user for them: the number, or the bridge's own id when hidden. */
export function whatsappAddressOf(sender: string): string | null {
  const id = /^@whatsapp_([^:]+):/.exec(sender)?.[1];
  return id ?? null;
}

/**
 * Talking to the bot over WhatsApp through the Matrix bridge: people message the deployment's number, each message of
 * its rooms reaches the bot as a direct conversation, and the bot's answers go back into the same room. The number is
 * an account connected by an admin with the bridge's QR code; the bridge is unofficial, so WhatsApp may block it.
 */
export class MatrixLineSurface implements MessagingSurface, MatrixLineInbound {
  readonly userMxid: string;
  private sink: ((event: MessagingInboundEvent) => Promise<void>) | undefined;
  private rooms = new Set<string>();
  private roomsReadAt = 0;

  constructor(
    private readonly deps: {
      client: MatrixClient;
      /** The bridge's login of the line. */
      loginId: string;
      /** The line's number, shown to people so they know where to send their code. */
      address?: string | undefined;
      now?: () => number;
    },
  ) {
    this.userMxid = deps.client.userMxid(MATRIX_LINE_USER);
  }

  describe(): AdapterDescriptor<{ providers: string[] }> {
    return {
      id: "matrix-line",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { providers: [PROVIDER] },
    };
  }

  platforms(): MessagingPlatformDescriptor[] {
    return [
      {
        provider: PROVIDER,
        capabilities: { direct: true, groups: false, receipt: null },
        ...(this.deps.address ? { address: this.deps.address } : {}),
      },
    ];
  }

  handleWebhook(): Promise<Response> | null {
    // Its messages come through the appservice of the Matrix server, not a webhook of its own.
    return null;
  }

  onInbound(sink: (event: MessagingInboundEvent) => Promise<void>): void {
    this.sink = sink;
  }

  /** Whether the room is one of the line's: the line's user has joined it. */
  async ownsRoom(roomId: string): Promise<boolean> {
    if (this.rooms.has(roomId)) return true;
    const now = (this.deps.now ?? Date.now)();
    if (now - this.roomsReadAt < ROOMS_FRESH_MS) return false;
    this.roomsReadAt = now;
    this.rooms = new Set(await this.deps.client.joinedRooms(MATRIX_LINE_USER));
    return this.rooms.has(roomId);
  }

  async receive(reply: MatrixReply): Promise<void> {
    // A bot answers written messages; a call or a voice message to the line has nothing for it to read.
    if (reply.call || reply.audio) return;
    if (!this.sink) {
      getLogger().info("whatsapp line message dropped", { reason: "no handler yet" });
      return;
    }
    if (!(await this.ownsRoom(reply.roomId))) {
      getLogger().info("whatsapp line message dropped", { reason: "not a room of the line" });
      return;
    }
    const from = whatsappAddressOf(reply.sender);
    if (!from) {
      getLogger().info("whatsapp line message dropped", {
        reason: "sender is not a WhatsApp user",
      });
      return;
    }
    getLogger().info("whatsapp line message received", {
      addressKind: /^\d+$/.test(from) ? "number" : "hidden",
    });
    await this.sink({
      type: "message",
      provider: PROVIDER,
      handle: reply.eventId,
      threadId: threadOf(reply.roomId),
      isDirect: true,
      from,
      fromLabel: null,
      channelName: null,
      participants: [],
      content: reply.text,
      mediaUrl: null,
    });
  }

  async invited(roomId: string): Promise<void> {
    await this.deps.client.joinRoom(MATRIX_LINE_USER, roomId);
    this.rooms.add(roomId);
  }

  async sendToThread(
    request: MessagingSendRequest,
    _context: AdapterContext,
  ): Promise<MessagingSendResult> {
    const handle = request.idempotencyKey ?? randomUUID();
    const connector = connectorRoomOf(request.threadId);
    if (connector) {
      try {
        await this.deps.client.sendText(connector.userId, connector.roomId, request.body, handle);
        const eventId = this.connectorReaction(request.threadId);
        if (eventId)
          await this.deps.client
            .sendReaction(connector.userId, connector.roomId, eventId, "✅", randomUUID())
            .catch(() => {});
      } catch (error) {
        const eventId = this.connectorReaction(request.threadId);
        if (eventId)
          await this.deps.client
            .sendReaction(connector.userId, connector.roomId, eventId, "❌", randomUUID())
            .catch(() => {});
        throw error;
      }
      return { handle };
    }
    const roomId = roomOf(request.threadId);
    if (!roomId) throw new Error("Not a WhatsApp line conversation");
    await this.deps.client.sendText(MATRIX_LINE_USER, roomId, request.body, handle);
    return { handle };
  }

  private connectorEvents = new Map<string, { eventId: string; reactions: boolean }>();

  rememberConnectorEvent(threadId: string, eventId: string, reactions = true): void {
    if (connectorRoomOf(threadId)) this.connectorEvents.set(threadId, { eventId, reactions });
  }

  private connectorReaction(threadId: string): string | null {
    const remembered = this.connectorEvents.get(threadId);
    return remembered?.reactions ? remembered.eventId : null;
  }

  async openDirectThread(provider: string, address: string): Promise<string> {
    if (provider !== PROVIDER) throw new Error("Not a WhatsApp line conversation");
    const { roomId } = await this.deps.client.startChat(
      MATRIX_LINE_USER,
      "whatsapp",
      this.deps.loginId,
      address,
    );
    await this.deps.client.joinRoom(MATRIX_LINE_USER, roomId).catch((error: unknown) => {
      // Already in the room is the usual case for a chat that existed.
      getLogger().info("whatsapp line join skipped", {
        name: error instanceof Error ? error.name : "unknown",
      });
    });
    this.rooms.add(roomId);
    return threadOf(roomId);
  }

  async acknowledge(): Promise<void> {
    // The bridge marks a message read on its own; there is no receipt to send.
  }
}

/**
 * The WhatsApp line as a messaging surface, when the deployment has the bridge and an admin connected the number; an
 * empty list otherwise. `onLine` hears the surface built, so the Matrix appservice hands it the line's messages.
 */
export async function whatsappLineSurfaces(input: {
  prisma: Pick<PrismaClient, "senderAccount">;
  client: MatrixClient | undefined;
  onLine?: (line: MatrixLineSurface | undefined) => void;
  /** Keep a surface for connector-store replies even when the deployment has no global WhatsApp line. */
  connectorOutbound?: boolean;
}): Promise<MessagingSurface[]> {
  const login = input.client ? await whatsappLineLogin(input.prisma).catch(() => null) : null;
  // Without a global line, the surface still exists so replies to connector-store numbers can go out;
  // it owns no rooms of its own then, so the global line inbound behaves as before.
  const line =
    input.client && (login || input.connectorOutbound)
      ? new MatrixLineSurface({
          client: input.client,
          loginId: login?.loginId ?? "",
          // The bridge names a WhatsApp login after its number.
          ...(/^\d{8,15}$/.test(login?.loginId ?? "") ? { address: login?.loginId } : {}),
        })
      : undefined;
  input.onLine?.(line);
  return line ? [line] : [];
}
