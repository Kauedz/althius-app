import type { SequenceChannel } from "@althius/contracts";
import { type PrismaClient, replanSender } from "@althius/db";

/**
 * Plans again what the person who approved a sequence sends, right after something about it changed: it was approved,
 * edited, paused, resumed or ended. The screen then shows the real times at once, not after the next pass of the
 * sender. A sequence nobody approved yet has no agenda.
 */
export async function replanAfterChange(
  deps: {
    prisma: Pick<PrismaClient, "targetSequence" | "targetSequenceStep">;
    senderAvailability?:
      | ((spaceId: string, userId: string, channel: SequenceChannel) => Promise<boolean>)
      | undefined;
  },
  spaceId: string,
  sequence: { approvedByUserId: string | null },
  options: { now?: Date; replan?: typeof replanSender } = {},
): Promise<void> {
  if (!sequence.approvedByUserId) return;
  await (options.replan ?? replanSender)(deps.prisma, {
    spaceId,
    userId: sequence.approvedByUserId,
    now: options.now ?? new Date(),
    hasAccount: deps.senderAvailability ?? (async () => true),
  });
}
