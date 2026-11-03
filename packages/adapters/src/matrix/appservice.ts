// What the Matrix server pushes to Althius as an appservice: batches of events in rooms where Althius users are. A
// message from someone else in a room Althius opened is a reply; everything else is not ours.
import { timingSafeEqual } from "node:crypto";

export interface MatrixReply {
  roomId: string;
  eventId: string;
  text: string;
}

export interface MatrixReplyDb {
  recordReply(reply: MatrixReply): Promise<unknown>;
}

function sameToken(given: string | null, expected: string): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The text of an event when it is a person's message: not a notice from a bridge, and not from an Althius user. */
function replyOf(event: unknown, ownPrefix: string): MatrixReply | null {
  const e = event as {
    type?: unknown;
    event_id?: unknown;
    room_id?: unknown;
    sender?: unknown;
    content?: { msgtype?: unknown; body?: unknown };
  };
  if (e?.type !== "m.room.message") return null;
  if (typeof e.event_id !== "string" || typeof e.room_id !== "string") return null;
  if (typeof e.sender !== "string" || e.sender.startsWith(ownPrefix)) return null;
  if (e.content?.msgtype !== "m.text" || typeof e.content.body !== "string") return null;
  return { roomId: e.room_id, eventId: e.event_id, text: e.content.body };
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
      const reply = replyOf(event, input.ownPrefix);
      if (reply) await input.db.recordReply(reply);
    }
  } catch {
    return { status: 500, body: { errcode: "M_UNKNOWN", error: "Could not handle the events" } };
  }
  return { status: 200, body: {} };
}
