// What the Matrix server pushes to Althius as an appservice: batches of events in rooms where Althius users are. A
// message from someone else in a room Althius opened is a reply; everything else is not ours.
import { timingSafeEqual } from "node:crypto";

export interface MatrixReply {
  roomId: string;
  eventId: string;
  text: string;
  /** Who wrote it: the bridge's user for the person on the network, like `@whatsapp_5511999990000:server`. */
  sender: string;
  /** A call on the network, which the bridge posts as a notice in the chat instead of a message. */
  call?: true;
  /** A voice message: where the homeserver keeps it (an mxc:// address), its type and length. */
  audio?: { url: string; mimeType: string; durationMs: number | null };
}

export interface MatrixReplyDb {
  /** Records a reply in a chat Althius opened; `"unknown_room"` when the room is none of those. */
  recordReply(reply: MatrixReply): Promise<unknown>;
}

/**
 * The deployment's WhatsApp line, the number people message to talk to their bot: a message in one of its rooms is a
 * conversation with the bot, and an invitation to a new one is accepted so its messages arrive.
 */
export interface MatrixLineInbound {
  /** The Matrix id of the line's user. */
  userMxid: string;
  receive(reply: MatrixReply): Promise<void>;
  invited(roomId: string): Promise<void>;
}

function sameToken(given: string | null, expected: string): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The text of an event when it is a person's message: not a notice from a bridge, and not from an Althius user. A call
 * comes as the bridge's own action message and is kept, marked as a call; its other action messages (a disappearing
 * timer, a history notice) are the bridge's and not the person's.
 */
function replyOf(event: unknown, ownPrefix: string): MatrixReply | null {
  const e = event as {
    type?: unknown;
    event_id?: unknown;
    room_id?: unknown;
    sender?: unknown;
    content?: {
      msgtype?: unknown;
      body?: unknown;
      url?: unknown;
      info?: { mimetype?: unknown; duration?: unknown };
      "com.beeper.action_message"?: { type?: unknown };
    };
  };
  if (e?.type !== "m.room.message") return null;
  if (typeof e.event_id !== "string" || typeof e.room_id !== "string") return null;
  if (typeof e.sender !== "string" || e.sender.startsWith(ownPrefix)) return null;
  const content = e.content;
  if (
    content?.msgtype === "m.audio" &&
    typeof content.url === "string" &&
    content.url.startsWith("mxc://")
  ) {
    const duration = content.info?.duration;
    return {
      roomId: e.room_id,
      eventId: e.event_id,
      text: typeof content.body === "string" ? content.body : "",
      sender: e.sender,
      audio: {
        url: content.url,
        mimeType: typeof content.info?.mimetype === "string" ? content.info.mimetype : "audio/ogg",
        durationMs: typeof duration === "number" && duration >= 0 ? Math.round(duration) : null,
      },
    };
  }
  if (e.content?.msgtype !== "m.text" || typeof e.content.body !== "string") return null;
  const action = e.content["com.beeper.action_message"];
  if (action && action.type !== "call") return null;
  return {
    roomId: e.room_id,
    eventId: e.event_id,
    text: e.content.body,
    sender: e.sender,
    ...(action ? { call: true as const } : {}),
  };
}

/** The room the line's user was invited to, when the event is that invitation. */
function invitationOf(event: unknown, userMxid: string): string | null {
  const e = event as {
    type?: unknown;
    room_id?: unknown;
    state_key?: unknown;
    content?: { membership?: unknown };
  };
  return e?.type === "m.room.member" &&
    e.state_key === userMxid &&
    e.content?.membership === "invite" &&
    typeof e.room_id === "string"
    ? e.room_id
    : null;
}

/**
 * Handles one transaction of the homeserver. A wrong token is refused before anything is read. A failure answers
 * 500 so the server sends the batch again, which is safe because an event is only ever recorded once.
 */
export async function handleMatrixTransaction(input: {
  authorization: string | null;
  hsToken: string;
  /** The start of an Althius user's id, like `@althius_`. */
  ownPrefix: string;
  body: unknown;
  db: MatrixReplyDb;
  line?: MatrixLineInbound | undefined;
}): Promise<{ status: 200 | 400 | 403 | 500; body: Record<string, unknown> }> {
  const bearer = /^Bearer (.+)$/.exec(input.authorization ?? "")?.[1] ?? null;
  if (!sameToken(bearer, input.hsToken)) {
    return { status: 403, body: { errcode: "M_FORBIDDEN", error: "Bad token" } };
  }
  const events = (input.body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) {
    return { status: 400, body: { errcode: "M_BAD_JSON", error: "No events" } };
  }
  try {
    for (const event of events) {
      const invitation = input.line ? invitationOf(event, input.line.userMxid) : null;
      if (invitation && input.line) {
        await input.line.invited(invitation);
        continue;
      }
      const reply = replyOf(event, input.ownPrefix);
      if (!reply) continue;
      // A chat Althius opened records the reply; any other room may be the line's, which tells for itself.
      const outcome = await input.db.recordReply(reply);
      if (outcome === "unknown_room" && input.line) await input.line.receive(reply);
    }
  } catch {
    return { status: 500, body: { errcode: "M_UNKNOWN", error: "Could not handle the events" } };
  }
  return { status: 200, body: {} };
}
