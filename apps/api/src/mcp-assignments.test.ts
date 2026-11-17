import { describe, expect, it, vi } from "vitest";
import {
  allowMcpServerForBots,
  allowMcpServersForBot,
  allowMcpServerWhereAvailable,
} from "./mcp-assignments.js";

const actor = { spaceId: "space-1", userId: "user-1" };

function fake(bots: string[], servers: string[]) {
  return {
    bot: { findMany: vi.fn().mockResolvedValue(bots.map((id) => ({ id }))) },
    mcpServer: { findMany: vi.fn().mockResolvedValue(servers.map((id) => ({ id }))) },
    botMcpServer: {
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
    },
  };
}

describe("allowing MCP servers for bots", () => {
  it("gives a new server to every active bot of the person in this space, all tools allowed", async () => {
    const db = fake(["bot-a", "bot-b"], []);
    const count = await allowMcpServerForBots(db as never, actor, "server-1");

    expect(count).toBe(2);
    expect(db.bot.findMany).toHaveBeenCalledWith({
      where: { spaceId: "space-1", userId: "user-1", archivedAt: null },
      select: { id: true },
    });
    expect(db.botMcpServer.createMany).toHaveBeenCalledWith({
      data: [
        {
          spaceId: "space-1",
          userId: "user-1",
          botId: "bot-a",
          serverId: "server-1",
          allowAllTools: true,
          allowedTools: [],
        },
        {
          spaceId: "space-1",
          userId: "user-1",
          botId: "bot-b",
          serverId: "server-1",
          allowAllTools: true,
          allowedTools: [],
        },
      ],
      skipDuplicates: true,
    });
  });

  it("writes nothing when the person has no bot yet", async () => {
    const db = fake([], []);
    expect(await allowMcpServerForBots(db as never, actor, "server-1")).toBe(0);
    expect(db.botMcpServer.createMany).not.toHaveBeenCalled();
  });

  it("starts a new bot with every enabled server available to the person here", async () => {
    const db = fake([], ["server-1", "server-2"]);
    const count = await allowMcpServersForBot(db as never, actor, "bot-new");

    expect(count).toBe(2);
    expect(db.mcpServer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ enabled: true, userId: "user-1" }),
      }),
    );
    expect(db.botMcpServer.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({ botId: "bot-new", serverId: "server-1" }),
          expect.objectContaining({ botId: "bot-new", serverId: "server-2" }),
        ],
        skipDuplicates: true,
      }),
    );
  });

  it("writes nothing for a new bot when there is no server", async () => {
    const db = fake([], []);
    expect(await allowMcpServersForBot(db as never, actor, "bot-new")).toBe(0);
    expect(db.botMcpServer.createMany).not.toHaveBeenCalled();
  });

  it("allows a multi-space or all-spaces server across every space it reaches inside a system tx", async () => {
    const bots = [
      { id: "bot-1", spaceId: "space-1" },
      { id: "bot-2", spaceId: "space-2" },
    ];
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ bypass: null }]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      bot: { findMany: vi.fn().mockResolvedValue(bots) },
      mcpServer: { findMany: vi.fn() },
      botMcpServer: {
        createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
      },
    };

    const count = await allowMcpServerWhereAvailable(tx as never, {
      id: "server-global",
      userId: "user-1",
      spaceId: "space-1",
      allSpaces: true,
    });

    expect(count).toBe(2);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.bot.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1", archivedAt: null },
      select: { id: true, spaceId: true },
    });
    expect(tx.botMcpServer.createMany).toHaveBeenCalledWith({
      data: [
        {
          spaceId: "space-1",
          userId: "user-1",
          botId: "bot-1",
          serverId: "server-global",
          allowAllTools: true,
          allowedTools: [],
        },
        {
          spaceId: "space-2",
          userId: "user-1",
          botId: "bot-2",
          serverId: "server-global",
          allowAllTools: true,
          allowedTools: [],
        },
      ],
      skipDuplicates: true,
    });
  });

  it("scopes allowMcpServerWhereAvailable to home and extraSpaceIds when allSpaces is false", async () => {
    const tx = {
      bot: { findMany: vi.fn().mockResolvedValue([{ id: "bot-2", spaceId: "space-2" }]) },
      mcpServer: { findMany: vi.fn() },
      botMcpServer: {
        createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
      },
    };

    const count = await allowMcpServerWhereAvailable(tx as never, {
      id: "server-scoped",
      userId: "user-1",
      spaceId: "space-1",
      allSpaces: false,
      extraSpaceIds: ["space-2"],
    });

    expect(count).toBe(1);
    expect(tx.bot.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        archivedAt: null,
        spaceId: { in: ["space-1", "space-2"] },
      },
      select: { id: true, spaceId: true },
    });
  });
});
