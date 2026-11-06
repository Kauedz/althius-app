import type { SequenceChannel } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import type { MailConnections } from "./composio-email-sender.js";
import { createComposioEmailSender } from "./composio-email-sender.js";
import type { MatrixClient } from "./matrix/client.js";
import type { MatrixChats, MatrixLogins } from "./matrix/sender.js";
import { createMatrixSequenceSender } from "./matrix/sender.js";
import type { SequenceDispatchResult, SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps, SequenceSendRefused } from "./sequence-dispatch.js";

/** Where messages can go out from: each provider is optional, and a person's own connection decides which is used. */
export interface SenderRoutes {
  matrix?: { client: MatrixClient; logins: MatrixLogins; chats?: MatrixChats } | undefined;
  /** E-mail from the person's own Gmail, connected through Composio. */
  mail?:
    | {
        resolve: Parameters<typeof createComposioEmailSender>[0]["resolve"];
        connections: MailConnections;
      }
    | undefined;
}

/**
 * The sender that picks, for each message, the account the person connected: e-mail through their Gmail when they
 * connected it through Composio, WhatsApp and LinkedIn through the Matrix bridge when they connected that way. A
 * channel none of them serves is refused for good.
 */
function routedSender(routes: SenderRoutes): SequenceSender {
  const viaMatrix = routes.matrix ? createMatrixSequenceSender(routes.matrix) : undefined;
  const viaMail = routes.mail ? createComposioEmailSender(routes.mail) : undefined;
  return {
    async send(message) {
      const mailbox =
        message.channel === "email" &&
        viaMail &&
        routes.mail &&
        (await routes.mail.connections.forUser(message.spaceId, message.senderUserId));
      const bridged =
        viaMatrix &&
        routes.matrix &&
        (await routes.matrix.logins.loginFor(
          message.spaceId,
          message.senderUserId,
          message.channel,
        ));
      const chosen = mailbox ? viaMail : bridged ? viaMatrix : undefined;
      if (!chosen) throw new SequenceSendRefused("no_sender_account");
      await chosen.send(message);
    },
  };
}

/**
 * Whether a person has an account connected that can send on a channel: their Gmail for e-mail, a bridged login for
 * WhatsApp or LinkedIn. The planner holds a step with none and says so, instead of retrying it every few seconds.
 */
export function senderAvailability(routes: SenderRoutes) {
  return async (spaceId: string, userId: string, channel: SequenceChannel): Promise<boolean> => {
    if (channel === "email" && routes.mail) {
      if (await routes.mail.connections.forUser(spaceId, userId)) return true;
    }
    if (routes.matrix) {
      return Boolean(await routes.matrix.logins.loginFor(spaceId, userId, channel));
    }
    return false;
  };
}

/**
 * Sends one message now, outside any sequence, through the same routes. Provider settings are read at each send, so
 * credentials saved later take effect without a restart.
 */
export function createOutboundSender(routes: SenderRoutes): SequenceSender {
  return {
    async send(message) {
      await routedSender(routes).send(message);
    },
  };
}

/**
 * One pass of sending: the steps of approved sequences that have fallen due go out from the connected account of
 * whoever approved the sequence. With no provider configured a pass does nothing and does not even read the
 * sequences. `prisma` must see every space (the worker's system client).
 */
export function createSequenceDispatcher(
  deps: SenderRoutes & {
    prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
    now?: () => Date;
    /** The planning, replaceable in tests. */
    replan?: Parameters<typeof dispatchDueSteps>[0]["replan"];
  },
): () => Promise<SequenceDispatchResult> {
  return async () => {
    if (!deps.matrix && !deps.mail) return { sent: 0, uncertain: 0, limitHits: [] };
    return dispatchDueSteps({
      prisma: deps.prisma,
      sender: routedSender(deps),
      now: (deps.now ?? (() => new Date()))(),
      hasAccount: senderAvailability(deps),
      replan: deps.replan,
    });
  };
}
