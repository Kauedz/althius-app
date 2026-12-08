import type {
  Actor,
  RoutineCalendarRun,
  RoutineHistory,
  RoutineRun,
  RoutineRunCursor,
} from "@althius/contracts";
import {
  ROUTINE_CALENDAR_MAX_RUNS,
  ROUTINE_HISTORY_PAGE_SIZE,
  routineCalendarStatus,
} from "@althius/contracts";
import { runFailureError } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { Prisma } from "@althius/db";
import { ORPCError } from "@orpc/server";

export async function listRoutineRuns(
  prisma: PrismaClient,
  actor: Actor,
  routineId: string,
  before?: RoutineRunCursor,
  limit = ROUTINE_HISTORY_PAGE_SIZE,
): Promise<RoutineHistory> {
  const routine = await prisma.routine.findFirst({
    where: {
      id: routineId,
      spaceId: actor.spaceId,
      userId: actor.userId,
      bot: { archivedAt: null },
    },
    select: { botId: true },
  });
  if (!routine) throw new ORPCError("NOT_FOUND");

  const rows = await prisma.run.findMany({
    where: {
      routineId,
      botId: routine.botId,
      spaceId: actor.spaceId,
      userId: actor.userId,
      ...(before
        ? {
            OR: [
              { createdAt: { lt: new Date(before.createdAt) } },
              { createdAt: new Date(before.createdAt), id: { lt: before.id } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      botId: true,
      threadId: true,
      thread: { select: { groupId: true } },
      status: true,
      error: true,
      createdAt: true,
      startedAt: true,
      completedAt: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const runs = rows.slice(0, limit);
  const last = runs.at(-1);
  const nextCursor =
    rows.length > limit && last ? { id: last.id, createdAt: last.createdAt.toISOString() } : null;
  // Routine runs can finish silently. A chat link is offered only when a message exists.
  const messages = runs.length
    ? await prisma.$queryRaw<Array<{ id: string; runId: string; threadId: string }>>(Prisma.sql`
        SELECT DISTINCT ON (m."runId") m.id, m."runId", m."threadId"
        FROM messages m
        INNER JOIN runs r ON r.id = m."runId" AND r."threadId" = m."threadId"
        INNER JOIN threads t ON t.id = m."threadId"
        WHERE r.id IN (${Prisma.join(runs.map((run) => run.id))})
          AND r."spaceId" = ${actor.spaceId} AND r."userId" = ${actor.userId}
          AND t."spaceId" = ${actor.spaceId} AND t."userId" = ${actor.userId}
          AND m.role = 'bot'
        ORDER BY m."runId", m."createdAt" DESC, m.id DESC
      `)
    : [];
  const replyByRun = new Map(messages.map((message) => [message.runId, message.id]));
  return {
    nextCursor,
    runs: runs.map((run) => ({
      id: run.id,
      botId: run.botId,
      groupId: run.thread.groupId,
      status: run.status as RoutineRun["status"],
      error: runFailureError({ type: `run.${run.status}`, payload: { error: run.error } }),
      createdAt: run.createdAt.toISOString(),
      startedAt: run.startedAt?.toISOString() ?? null,
      completedAt: run.completedAt?.toISOString() ?? null,
      messageId: replyByRun.get(run.id) ?? null,
    })),
  };
}

/**
 * Past runs of the person's own routines in this workspace inside `[from, to]`, for the calendar. Same
 * ownership as routines.listSpace: the person's routines on bots that are not archived.
 */
export async function listRoutineCalendarRuns(
  prisma: PrismaClient,
  actor: Actor,
  from: Date,
  to: Date,
): Promise<RoutineCalendarRun[]> {
  const rows = await prisma.run.findMany({
    where: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      createdAt: { gte: from, lte: to },
      routine: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        bot: { userId: actor.userId, archivedAt: null },
      },
    },
    select: { id: true, routineId: true, status: true, createdAt: true, startedAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: ROUTINE_CALENDAR_MAX_RUNS,
  });
  return rows.flatMap((row) =>
    row.routineId
      ? [
          {
            id: row.id,
            routineId: row.routineId,
            at: (row.startedAt ?? row.createdAt).toISOString(),
            status: routineCalendarStatus(row.status),
          },
        ]
      : [],
  );
}
