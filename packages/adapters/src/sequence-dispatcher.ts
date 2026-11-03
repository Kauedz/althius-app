import type { PrismaClient } from "@rakazo/db";
import type { SequenceDispatchResult } from "./sequence-dispatch.js";
import { dispatchDueSteps } from "./sequence-dispatch.js";
import type { SenderAccounts } from "./unipile/sender.js";
import { createUnipileSequenceSender } from "./unipile/sender.js";
import type { UnipileSettings } from "./unipile/settings.js";

/**
 * One pass of sending: the steps of approved sequences that have fallen due go out through Unipile, from the
 * connected account of whoever approved the sequence. Until Unipile has its credentials a pass does nothing and does
 * not even read the sequences. `prisma` must see every space (the worker's system client).
 */
export function createSequenceDispatcher(deps: {
  prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
  unipile: Pick<UnipileSettings, "resolve">;
  accounts: SenderAccounts;
  now?: () => Date;
}): () => Promise<SequenceDispatchResult> {
  return async () => {
    const unipile = await deps.unipile.resolve();
    if (!unipile) return { sent: 0, uncertain: 0 };
    return dispatchDueSteps({
      prisma: deps.prisma,
      sender: createUnipileSequenceSender({ bridge: unipile.bridge, accounts: deps.accounts }),
      now: (deps.now ?? (() => new Date()))(),
    });
  };
}
