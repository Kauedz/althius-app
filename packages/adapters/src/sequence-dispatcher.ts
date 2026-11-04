import type { PrismaClient } from "@althius/db";
import type { MailConnections } from "./composio-email-sender.js";
import { createComposioEmailSender } from "./composio-email-sender.js";
import type { MatrixClient } from "./matrix/client.js";
import type { MatrixChats, MatrixLogins } from "./matrix/sender.js";
import { createMatrixSequenceSender } from "./matrix/sender.js";
import type { SequenceDispatchResult, SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps, SequenceSendRefused } from "./sequence-dispatch.js";
import type { SenderAccounts } from "./unipile/sender.js";
import { createUnipileSequenceSender } from "./unipile/sender.js";
import type { UnipileSettings } from "./unipile/settings.js";

/** Where messages can go out from: each provider is optional, and a person's own connection decides which is used. */
export interface SenderRoutes {
  unipile: Pick<UnipileSettings, "resolve">;
  accounts: SenderAccounts;
  matrix?: { client: MatrixClient; logins: MatrixLogins; chats?: MatrixChats } | undefined;
  /** E-mail from the person's own Gmail, connected through Composio. */
  mail?:
    | {
        resolve: Parameters<typeof createComposioEmailSender>[0]["resolve"];
        connections: MailConnections;
      }
    | undefined;
}

type ResolvedUnipile = Awaited<ReturnType<SenderRoutes["unipile"]["resolve"]>>;

/**
 * The sender that picks, for each message, the account the person connected: e-mail through their Gmail when they
 * connected it through Composio, WhatsApp and LinkedIn through the Matrix bridge when they connected that way, and
 * everything else through Unipile. A channel none of them serves is refused for good.
 */
function routedSender(routes: SenderRoutes, unipile: ResolvedUnipile): SequenceSender {
  const viaUnipile = unipile
    ? createUnipileSequenceSender({ bridge: unipile.bridge, accounts: routes.accounts })
    : undefined;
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
      const chosen = mailbox ? viaMail : bridged ? viaMatrix : viaUnipile;
      if (!chosen) throw new SequenceSendRefused("no_sender_account");
      await chosen.send(message);
    },
  };
}

/**
 * Sends one message now, outside any sequence, through the same routes. Provider settings are read at each send, so
 * credentials saved later take effect without a restart.
 */
export function createOutboundSender(routes: SenderRoutes): SequenceSender {
  return {
    async send(message) {
      await routedSender(routes, await routes.unipile.resolve()).send(message);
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
  },
): () => Promise<SequenceDispatchResult> {
  return async () => {
    const unipile = await deps.unipile.resolve();
    if (!unipile && !deps.matrix && !deps.mail) return { sent: 0, uncertain: 0 };
    return dispatchDueSteps({
      prisma: deps.prisma,
      sender: routedSender(deps, unipile),
      now: (deps.now ?? (() => new Date()))(),
    });
  };
}
