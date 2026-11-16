import type { Actor } from "@althius/contracts";
import type { Prisma } from "@althius/db";
import { availableInSpace } from "@althius/db";

type Client = Pick<Prisma.TransactionClient, "bot" | "botMcpServer" | "mcpServer">;

/**
 * A server only reaches the bots it is allowed for. The person who connects one expects their bots to use it, so a
 * server they add goes to every bot they have in this space, and a bot they create starts with all of them. They can
 * still take it away from a bot in its settings.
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
