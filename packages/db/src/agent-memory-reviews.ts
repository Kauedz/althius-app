import type { PrismaClient } from "./generated/prisma/client.js";

type Reviews = Pick<PrismaClient, "agentMemoryReview">;

/** Counts one finished turn of a thread for its memory review. */
export async function recordMemoryReviewTurn(
  prisma: Reviews,
  input: { spaceId: string; botId: string; userId: string; threadId: string },
): Promise<{ pendingTurns: number; reviewedUpToSeq: number }> {
  return prisma.agentMemoryReview.upsert({
    where: { threadId: input.threadId },
    create: { ...input, pendingTurns: 1 },
    update: { pendingTurns: { increment: 1 } },
    select: { pendingTurns: true, reviewedUpToSeq: true },
  });
}

export async function loadMemoryReview(prisma: Reviews, threadId: string) {
  return prisma.agentMemoryReview.findUnique({
    where: { threadId },
    select: { reviewedUpToSeq: true, pendingTurns: true, lastReviewedAt: true },
  });
}

/**
 * Moves the cursor past the reviewed messages, only from where this review started, so two
 * workers never apply the same chat twice. Returns false when another review moved it first.
 */
export async function advanceMemoryReview(
  prisma: Reviews,
  input: {
    threadId: string;
    fromSeq: number;
    toSeq: number;
    changes: unknown[];
    skillSuggestion?: string;
  },
): Promise<boolean> {
  const moved = await prisma.agentMemoryReview.updateMany({
    where: { threadId: input.threadId, reviewedUpToSeq: input.fromSeq },
    data: {
      reviewedUpToSeq: input.toSeq,
      pendingTurns: 0,
      lastReviewedAt: new Date(),
      lastChanges: input.changes as never,
      ...(input.skillSuggestion ? { pendingSkillSuggestion: input.skillSuggestion } : {}),
    },
  });
  return moved.count > 0;
}

/** Reads the skill suggestion a review left and clears it, so the bot asks only once. */
export async function takePendingSkillSuggestion(
  prisma: Reviews,
  threadId: string,
): Promise<string | null> {
  const row = await prisma.agentMemoryReview.findUnique({
    where: { threadId },
    select: { pendingSkillSuggestion: true },
  });
  if (!row?.pendingSkillSuggestion) return null;
  const cleared = await prisma.agentMemoryReview.updateMany({
    where: { threadId, pendingSkillSuggestion: row.pendingSkillSuggestion },
    data: { pendingSkillSuggestion: null },
  });
  return cleared.count > 0 ? row.pendingSkillSuggestion : null;
}
