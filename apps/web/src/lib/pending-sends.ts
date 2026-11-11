import type { ThreadMessage } from "@althius/contracts";

/**
 * A message the person just sent, shown at once while the server stores it. It leaves the list when
 * the stored message reaches the thread, or when the send fails.
 */
export interface PendingSend {
  clientNonce: string;
  /** The bot or group the message was written to. */
  threadKey: string;
  text: string;
  createdAt: string;
  /** How many of the person's messages the thread must hold before this one counts as stored. */
  storedAt: number;
  /** The stored message, once the server answered the send. */
  messageId?: string;
}

export const PENDING_MESSAGE_PREFIX = "pending:";

function userMessageCount(messages: readonly ThreadMessage[]): number {
  return messages.filter((message) => message.role === "user").length;
}

/** Remembers a send. Sends still waiting ahead of it are counted so each waits for its own message. */
export function addPendingSend(
  pending: readonly PendingSend[],
  messages: readonly ThreadMessage[],
  send: Omit<PendingSend, "storedAt" | "messageId">,
): PendingSend[] {
  const ahead = pendingSendsFor(pending, messages, send.threadKey).length;
  return [...pending, { ...send, storedAt: userMessageCount(messages) + ahead + 1 }];
}

/** The sends of this thread whose stored message has not arrived yet. */
export function pendingSendsFor(
  pending: readonly PendingSend[],
  messages: readonly ThreadMessage[],
  threadKey: string | undefined,
): PendingSend[] {
  if (!threadKey) return [];
  const stored = userMessageCount(messages);
  const ids = new Set(messages.map((message) => message.id));
  return pending.filter(
    (send) =>
      send.threadKey === threadKey &&
      stored < send.storedAt &&
      !(send.messageId && ids.has(send.messageId)),
  );
}

/** The thread's messages followed by what the person sent and the server has not confirmed yet. */
export function withPendingSends(
  messages: readonly ThreadMessage[],
  pending: readonly PendingSend[],
  threadId: string,
): ThreadMessage[] {
  if (pending.length === 0) return messages as ThreadMessage[];
  const lastSeq = messages.reduce((seq, message) => Math.max(seq, message.seq), 0);
  return [
    ...messages,
    ...pending.map(
      (send, index): ThreadMessage => ({
        id: `${PENDING_MESSAGE_PREFIX}${send.clientNonce}`,
        threadId,
        seq: lastSeq + index + 1,
        role: "user",
        blocks: [{ kind: "text", text: send.text }],
        createdAt: send.createdAt,
      }),
    ),
  ];
}

/** The server stored the message: from now on its id settles whether the thread already shows it. */
export function confirmPendingSend(
  pending: readonly PendingSend[],
  clientNonce: string,
  messageId: string | undefined,
): PendingSend[] {
  return pending.map((send) => (send.clientNonce === clientNonce ? { ...send, messageId } : send));
}

export function removePendingSend(
  pending: readonly PendingSend[],
  clientNonce: string,
): PendingSend[] {
  return pending.filter((send) => send.clientNonce !== clientNonce);
}
