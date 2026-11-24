// Sends the e-mail step of a sequence from the sender's own Gmail or Outlook, connected through Composio like any other
// app.
// Whose mailbox sends is the sender's connection; nothing here knows how Composio authorizes it. A failure is one of
// two things for the dispatcher: a refusal for good (nothing went out) or an error it leaves alone (the outcome is
// unknown, because a failed call may still have delivered).
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { SequenceSender } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

/** The mailboxes a sequence can send from, as Composio names their apps. */
export const MAILBOX_PROVIDERS = ["gmail", "outlook"] as const;

/** How each mailbox sends one plain-text message. */
function sendCall(provider: string, message: { to: string; subject: string; body: string }) {
  return provider === "outlook"
    ? {
        tool: "OUTLOOK_SEND_EMAIL",
        args: { to: message.to, subject: message.subject, body: message.body, is_html: false },
      }
    : {
        tool: "GMAIL_SEND_EMAIL",
        args: {
          recipient_email: message.to,
          subject: message.subject,
          body: message.body,
          is_html: false,
        },
      };
}

/** The person's connected Gmail or Outlook, as the connections table keeps it. */
export interface MailConnection {
  id: string;
  provider: string;
  displayName: string;
  providerRef: string | null;
}

export interface MailConnections {
  /** The person's connected mailbox in this space, or null when they have none. */
  forUser(spaceId: string, userId: string): Promise<MailConnection | null>;
}

/** How long one send may take before it counts as unknown. */
const SEND_TIMEOUT_MS = 30_000;

/** Composio says so in words when the account must be connected again; nothing went out then. */
const RECONNECT = /no longer active|no active composio connection/i;

export function createComposioEmailSender(deps: {
  /** The Composio provider, or undefined while it is not set up. */
  resolve: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  connections: MailConnections;
}): SequenceSender {
  return {
    async send(message) {
      if (message.channel !== "email") throw new SequenceSendRefused("channel_not_mail");
      if (!message.to.email) throw new SequenceSendRefused("invalid_email");
      const connection = await deps.connections.forUser(message.spaceId, message.senderUserId);
      if (!connection) throw new SequenceSendRefused("no_sender_account");
      const composio = await deps.resolve();
      if (!composio) throw new SequenceSendRefused("composio_off");

      const context: AdapterContext = {
        operationId: "sequence.send",
        traceId: "sequence.send",
        spaceId: message.spaceId,
        userId: message.senderUserId,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        connectedConnections: [
          {
            id: connection.id,
            connectorId: "composio",
            externalId: connection.provider,
            displayName: connection.displayName,
            ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
          },
        ],
        connectedProviders: [connection.provider],
      };
      let done = false;
      const call = sendCall(connection.provider, {
        to: message.to.email,
        subject: message.subject ?? "",
        body: message.body,
      });
      for await (const event of composio.execute({ ...call, executionId: randomUUID() }, context)) {
        if (event.type === "error") {
          if (RECONNECT.test(event.message)) throw new SequenceSendRefused("connection_expired");
          throw new Error(`Composio could not confirm the send: ${event.message}`);
        }
        if (event.type === "result") done = true;
      }
      if (!done) throw new Error("Composio ended without a result.");
    },
  };
}
