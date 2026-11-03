import type { PrismaClient } from "@rakazo/db";
import type { MatrixClient } from "./matrix/client.js";
import type { MatrixChats, MatrixLogins } from "./matrix/sender.js";
import { createMatrixSequenceSender } from "./matrix/sender.js";
import type { SequenceDispatchResult, SequenceSender } from "./sequence-dispatch.js";
import { dispatchDueSteps, SequenceSendRefused } from "./sequence-dispatch.js";
import type { SenderAccounts } from "./unipile/sender.js";
import { createUnipileSequenceSender } from "./unipile/sender.js";
import type { UnipileSettings } from "./unipile/settings.js";

/**
 * One pass of sending: the steps of approved sequences that have fallen due go out from the connected account of
 * whoever approved the sequence. WhatsApp and LinkedIn go through the Matrix bridge when the person connected
 * through it; everything else goes through Unipile. Without either configured a pass does nothing and does not even
 * read the sequences. `prisma` must see every space (the worker's system client).
 */
export function createSequenceDispatcher(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
  unipile: Pick<UnipileSettings, "resolve">;
  accounts: SenderAccounts;
  matrix?: { client: MatrixClient; logins: MatrixLogins; chats?: MatrixChats } | undefined;
  now?: () => Date;
}): () => Promise<SequenceDispatchResult> {
  return async () => {
    const unipile = await deps.unipile.resolve();
    const viaUnipile = unipile
      ? createUnipileSequenceSender({ bridge: unipile.bridge, accounts: deps.accounts })
      : undefined;
    const viaMatrix = deps.matrix ? createMatrixSequenceSender(deps.matrix) : undefined;
    if (!viaUnipile && !viaMatrix) return { sent: 0, uncertain: 0 };
    const sender: SequenceSender = {
      async send(message) {
        const bridged =
          viaMatrix &&
          deps.matrix &&
          (await deps.matrix.logins.loginFor(
            message.spaceId,
            message.senderUserId,
            message.channel,
          ));
        const chosen = bridged ? viaMatrix : viaUnipile;
        if (!chosen) throw new SequenceSendRefused("no_sender_account");
        await chosen.send(message);
      },
    };
    return dispatchDueSteps({
      prisma: deps.prisma,
      sender,
      now: (deps.now ?? (() => new Date()))(),
    });
  };
}
