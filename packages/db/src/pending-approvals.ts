import type { PendingApproval } from "@althius/contracts";
import { MessageBlock as MessageBlockSchema } from "@althius/contracts";
import { isApprovalAskBlock } from "@althius/core";
import type { PrismaClient } from "./client.js";

const MOST_PENDING = 100;

/**
 * The approval cards the person's bots are waiting on, from every chat of the Space. A run waits on one card at a
 * time, so each waiting run gives at most its latest pending approval. Secrets and questions are not approvals.
 */
export async function listPendingApprovals(
  prisma: PrismaClient,
  { spaceId, userId }: { spaceId: string; userId: string },
): Promise<PendingApproval[]> {
  const runs = await prisma.run.findMany({
    where: { spaceId, userId, status: "waiting_input", bot: { archivedAt: null } },
    select: {
      id: true,
      botId: true,
      bot: { select: { name: true } },
      thread: { select: { groupId: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: MOST_PENDING,
  });
  if (runs.length === 0) return [];
  const messages = await prisma.message.findMany({
    where: { runId: { in: runs.map((run) => run.id) }, role: "bot" },
    select: { id: true, runId: true, blocks: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const triggerRuns =
    typeof (prisma as Partial<Pick<PrismaClient, "funnelTriggerRun">>).funnelTriggerRun
      ?.findMany === "function"
      ? await prisma.funnelTriggerRun.findMany({
          where: { spaceId, runId: { in: runs.map((run) => run.id) } },
          select: { runId: true, accountId: true },
        })
      : [];
  const accountIdByRunId = new Map<string, string>();
  for (const row of triggerRuns) {
    if (row.runId && row.accountId) accountIdByRunId.set(row.runId, row.accountId);
  }
  const approvals: PendingApproval[] = [];
  for (const run of runs) {
    for (const message of messages) {
      if (message.runId !== run.id) continue;
      const parsed = MessageBlockSchema.array().safeParse(message.blocks);
      if (!parsed.success) continue;
      const block = parsed.data.find(
        (candidate) =>
          candidate.kind === "ask" &&
          candidate.status !== "answered" &&
          isApprovalAskBlock(candidate),
      );
      if (!block) continue;
      const accountId = accountIdByRunId.get(run.id);
      approvals.push({
        runId: run.id,
        messageId: message.id,
        botId: run.botId,
        botName: run.bot.name,
        groupId: run.thread.groupId,
        ...(accountId ? { accountId } : {}),
        createdAt: message.createdAt.toISOString(),
        block,
      });
      break;
    }
  }
  return approvals;
}
