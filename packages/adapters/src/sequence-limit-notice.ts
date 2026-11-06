import { limitNoticeNonce, limitNoticeText, PRIMARY_BOT_SPAWN_KEY } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createThreadMessage } from "@althius/db";
import type { OwnedLimitHit } from "./sequence-dispatch.js";

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

/**
 * Tells the person, through the Orb, when an account's limit held sends back. Each limit is told once per day: the
 * message carries a key built from it, and a second try with the same key is refused by the database and dropped.
 * A person with no Orb conversation is not told, since there is nowhere to say it. Returns how many were told.
 */
export async function announceLimitHits(
  deps: {
    prisma: Pick<PrismaClient, "thread">;
    events: { notify(threadId: string, seq: number): Promise<unknown> };
    create?: typeof createThreadMessage;
  },
  hits: readonly OwnedLimitHit[],
): Promise<number> {
  const create = deps.create ?? createThreadMessage;
  let told = 0;
  for (const hit of hits) {
    const thread = await deps.prisma.thread.findFirst({
      where: {
        spaceId: hit.spaceId,
        userId: hit.userId,
        bot: { spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
      },
      select: { id: true, botId: true },
    });
    if (!thread?.botId) continue;
    try {
      const message = await create(deps.prisma as PrismaClient, {
        threadId: thread.id,
        role: "bot",
        botId: thread.botId,
        blocks: [{ kind: "text", text: limitNoticeText(hit) }],
        clientNonce: limitNoticeNonce(hit.userId, hit),
      });
      await deps.events.notify(thread.id, message.seq).catch(() => undefined);
      told += 1;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  return told;
}
