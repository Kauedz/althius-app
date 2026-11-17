import type { Actor } from "@althius/contracts";
import type { Prisma } from "@althius/db";
import { availableInSpace, runAsSystemInTransaction } from "@althius/db";

type Client = Pick<Prisma.TransactionClient, "bot" | "botMcpServer" | "mcpServer"> &
  Partial<Pick<Prisma.TransactionClient, "$queryRaw">>;

/**
 * A server only reaches the bots it is allowed for. The person who connects one expects their bots to use it, so a
 * server they add goes to every bot they have in its available spaces, and a bot they create starts with all of them.
 * They can still take it away from a bot in its settings.
 */
export async function allowMcpServerForBots(
  db: Client,
  actor: Pick<Actor, "spaceId" | "userId">,
  serverId: string,
): Promise<number> {
  const bots = await db.bot.findMany({
    where: { spaceId: actor.spaceId, userId: actor.userId, archivedAt: null },
    select: { id: true },
  });
  if (bots.length === 0) return 0;
  const created = await db.botMcpServer.createMany({
    data: bots.map((bot) => ({
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId: bot.id,
      serverId,
      allowAllTools: true,
      allowedTools: [],
    })),
    skipDuplicates: true,
  });
  return created.count;
}

/** Allow an enabled server for all active bots owned by the user across every space the server reaches. */
export async function allowMcpServerWhereAvailable(
  db: Client,
  server: {
    id: string;
    userId: string;
    spaceId: string;
    allSpaces: boolean;
    extraSpaceIds?: readonly string[];
  },
): Promise<number> {
  const spaces = [...new Set([server.spaceId, ...(server.extraSpaceIds ?? [])])];
  const reachesOtherSpaces = server.allSpaces || spaces.length > 1;
  const grant = async () => {
    const bots = await db.bot.findMany({
      where: {
        userId: server.userId,
        archivedAt: null,
        ...(server.allSpaces ? {} : { spaceId: { in: spaces } }),
      },
      select: { id: true, spaceId: true },
    });
    if (bots.length === 0) return 0;
    const created = await db.botMcpServer.createMany({
      data: bots.map((bot) => ({
        spaceId: bot.spaceId ?? server.spaceId,
        userId: server.userId,
        botId: bot.id,
        serverId: server.id,
        allowAllTools: true,
        allowedTools: [],
      })),
      skipDuplicates: true,
    });
    return created.count;
  };
  if (reachesOtherSpaces && typeof db.$queryRaw === "function") {
    return runAsSystemInTransaction(
      db as Prisma.TransactionClient,
      "allow an MCP server for the owner's bots where it is available",
      grant,
    );
  }
  return grant();
}

/** Every enabled server this person has available in the space, for a bot just made. */
export async function allowMcpServersForBot(
  db: Client,
  actor: Pick<Actor, "spaceId" | "userId">,
  botId: string,
): Promise<number> {
  const servers = await db.mcpServer.findMany({
    where: { enabled: true, ...availableInSpace(actor) },
    select: { id: true },
  });
  if (servers.length === 0) return 0;
  const created = await db.botMcpServer.createMany({
    data: servers.map((server) => ({
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId,
      serverId: server.id,
      allowAllTools: true,
      allowedTools: [],
    })),
    skipDuplicates: true,
  });
  return created.count;
}
