import type { RouterContext } from "./context.js";

const TODAY_LIMIT = 20;

export function todayRoutes(ctx: RouterContext) {
  const { deps, repos, todayEnabled } = ctx;
  return {
    today: {
      summary: todayEnabled.today.summary.handler(async ({ context, input }) => {
        if (input.botId) await repos.getBot(context.actor, input.botId);
        const now = new Date();
        const endOfToday = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999),
        );
        const horizon = new Date(endOfToday.getTime() + 7 * 86_400_000);

        const [scratchpadRows, accountRows, routineRows] = await Promise.all([
          deps.prisma.scratchpadItem.findMany({
            where: {
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              status: "open",
              ...(input.botId ? { botId: input.botId } : {}),
              OR: [{ dueAt: { lte: endOfToday } }, { priority: "high" }],
            },
            orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
            take: TODAY_LIMIT,
          }),
          deps.prisma.targetAccount.findMany({
            where: {
              spaceId: context.actor.spaceId,
              archivedAt: null,
              nextStepAt: { not: null, lte: horizon },
            },
            select: {
              id: true,
              name: true,
              domain: true,
              stage: true,
              nextStepAt: true,
              nextStepNote: true,
            },
            orderBy: [{ nextStepAt: "asc" }, { id: "asc" }],
            take: TODAY_LIMIT,
          }),
          deps.prisma.routine.findMany({
            where: {
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              active: true,
              nextRunAt: { not: null, lte: horizon },
              ...(input.botId ? { botId: input.botId } : {}),
            },
            select: {
              id: true,
              botId: true,
              name: true,
              nextRunAt: true,
              bot: { select: { name: true } },
            },
            orderBy: [{ nextRunAt: "asc" }, { id: "asc" }],
            take: TODAY_LIMIT,
          }),
        ]);

        return {
          scratchpad: scratchpadRows.map((row) => ({
            id: row.id,
            botId: row.botId,
            title: row.title,
            status: row.status as "open" | "done" | "parked",
            notes: row.notes,
            dueAt: row.dueAt ? row.dueAt.toISOString() : null,
            priority: (row.priority === "high" ? "high" : "normal") as "high" | "normal",
            accountId: row.accountId,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          })),
          accounts: accountRows.flatMap((row) =>
            row.nextStepAt
              ? [
                  {
                    id: row.id,
                    name: row.name,
                    domain: row.domain,
                    stage: row.stage,
                    nextStepAt: row.nextStepAt.toISOString(),
                    nextStepNote: row.nextStepNote,
                  },
                ]
              : [],
          ),
          routines: routineRows.flatMap((row) =>
            row.nextRunAt
              ? [
                  {
                    id: row.id,
                    botId: row.botId,
                    botName: row.bot.name,
                    name: row.name,
                    nextRunAt: row.nextRunAt.toISOString(),
                  },
                ]
              : [],
          ),
        };
      }),
    },
  };
}
