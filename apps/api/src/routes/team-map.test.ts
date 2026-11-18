import type { Actor, Bot } from "@althius/contracts";
import { call, ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouterContext } from "./context.js";
import type { TeamMapDeliveryAdapter } from "./team-map.js";
import { teamMapRoutes } from "./team-map.js";

const actorA: Actor = {
  userId: "user-1",
  spaceId: "space-a",
  email: "ada@example.com",
  isDeploymentOwner: false,
};

function makeBot(overrides: Partial<Bot> & { id: string; name: string }): Bot {
  return {
    spaceId: "space-a",
    title: "",
    description: "",
    instructions: "",
    color: "blue",
    notifyOnFinish: true,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    unread: false,
    parentBotId: null,
    memoryScope: null,
    threadId: `thread-${overrides.id}`,
    preview: "",
    status: "idle",
    runErrorId: null,
    computerMode: "dedicated",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    voiceId: null,
    autoSpeak: false,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    fleetManagement: false,
    disabledBuiltinTools: [],
    webhookConfigured: false,
    spawnKey: null,
    ...overrides,
  };
}

function makeHarness(options: {
  teamMapEnabled: boolean;
  teamMapBroadcastEnabled: boolean;
  bots?: Bot[];
}) {
  const sendMessageToBot = vi.fn(async () => undefined);
  const stopBot = vi.fn(async () => undefined);
  const adapter: TeamMapDeliveryAdapter = { sendMessageToBot, stopBot };
  const spaceBots = options.bots ?? [
    makeBot({ id: "chief-1", name: "Chief", fleetManagement: true }),
    makeBot({ id: "bot-a", name: "Maya", sectionId: "sec-sales", status: "running" }),
    makeBot({ id: "bot-b", name: "Theo", sectionId: "sec-sales" }),
    makeBot({ id: "bot-hidden", name: "Hidden", archivedAt: "2026-02-01T00:00:00.000Z" }),
  ];

  const deps = {
    prisma: {
      bot: {
        findMany: vi.fn(async () => spaceBots),
      },
      botSection: {
        findMany: vi.fn(async () => [
          {
            id: "sec-sales",
            spaceId: "space-a",
            name: "Vendas",
            position: 0,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
          },
        ]),
      },
      membership: {
        findUnique: vi.fn(async () => ({ role: "owner" })),
      },
    } as never,
    env: {
      teamMapEnabled: options.teamMapEnabled,
      teamMapBroadcastEnabled: options.teamMapBroadcastEnabled,
      defaultProvider: "openai",
      defaultModel: "gpt-4o",
      webOrigin: "http://localhost:5173",
      screenProxySecret: "test-secret",
      sandboxProvider: "fake",
      agentRuntime: "pi",
    },
  } as never;

  const ctx = createRouterContext(deps);
  // Stub listBots on repos so unit tests control space isolation cleanly without full Prisma setup.
  ctx.repos.listBots = vi.fn(async (actor) =>
    spaceBots.filter((bot) => bot.spaceId === actor.spaceId && !bot.archivedAt),
  ) as never;
  ctx.repos.listBotSections = vi.fn(async (actor) =>
    actor.spaceId === "space-a"
      ? [
          {
            id: "sec-sales",
            name: "Vendas",
            position: 0,
            botIds: ["bot-a", "bot-b"],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ]
      : [],
  ) as never;

  const routes = teamMapRoutes(ctx, adapter);
  return { routes, sendMessageToBot, stopBot };
}

describe("teamMap RPC routes (F5)", () => {
  it("returns NOT_FOUND when TEAM_MAP_ENABLED or TEAM_MAP_BROADCAST_ENABLED is off", async () => {
    const { routes } = makeHarness({ teamMapEnabled: false, teamMapBroadcastEnabled: false });
    await expect(
      call(routes.teamMap.list, undefined, { context: { actor: actorA } as never }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const mapOnly = makeHarness({ teamMapEnabled: true, teamMapBroadcastEnabled: false });
    await expect(
      call(
        mapOnly.routes.teamMap.broadcast,
        { message: "@Maya ping" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lists only visible bots in the actor's active space", async () => {
    const { routes } = makeHarness({
      teamMapEnabled: true,
      teamMapBroadcastEnabled: true,
      bots: [
        makeBot({ id: "chief-a", name: "Chief A", fleetManagement: true, spaceId: "space-a" }),
        makeBot({
          id: "hidden-a",
          name: "Archived",
          archivedAt: "2026-01-02T00:00:00.000Z",
          spaceId: "space-a",
        }),
        makeBot({ id: "other-space", name: "Spy", spaceId: "space-b" }),
      ],
    });
    const list = await call(routes.teamMap.list, undefined, {
      context: { actor: actorA } as never,
    });
    expect(list.bots.map((b) => b.id)).toEqual(["chief-a"]);
    expect(list.bots[0]?.chiefOfStaff).toBe(true);
  });

  it("routes @everyone to Chief alone, delivers stop to all bots, and enforces >10 confirmation when no Chief exists (E5)", async () => {
    const withChief = makeHarness({ teamMapEnabled: true, teamMapBroadcastEnabled: true });
    const everyoneRes = await call(
      withChief.routes.teamMap.broadcast,
      { message: "@everyone check pipeline", clientNonce: "n1" },
      { context: { actor: actorA } as never },
    );
    expect(everyoneRes.chiefRouted).toBe(true);
    expect(everyoneRes.deliveredTo).toEqual([{ botId: "chief-1", name: "Chief" }]);
    expect(withChief.sendMessageToBot).toHaveBeenCalledTimes(1);

    const stopRes = await call(
      withChief.routes.teamMap.broadcast,
      { message: "@everyone pare" },
      { context: { actor: actorA } as never },
    );
    expect(stopRes.stopped).toBe(true);
    expect(stopRes.deliveredTo.map((d) => d.botId)).toEqual(["chief-1", "bot-a", "bot-b"]);
    expect(withChief.stopBot).toHaveBeenCalledTimes(3);

    // Without Chief and >10 bots, require explicit confirmAll=true before sending
    const elevenBots = Array.from({ length: 11 }, (_, i) =>
      makeBot({ id: `bot-${i}`, name: `Agent${i}`, fleetManagement: false }),
    );
    const noChief = makeHarness({
      teamMapEnabled: true,
      teamMapBroadcastEnabled: true,
      bots: elevenBots,
    });
    const gateRes = await call(
      noChief.routes.teamMap.broadcast,
      { message: "@everyone deploy" },
      { context: { actor: actorA } as never },
    );
    expect(gateRes.requiresConfirm).toBe(true);
    expect(gateRes.recipientCount).toBe(11);
    expect(noChief.sendMessageToBot).not.toHaveBeenCalled();

    const confirmedRes = await call(
      noChief.routes.teamMap.broadcast,
      { message: "@everyone deploy", confirmAll: true },
      { context: { actor: actorA } as never },
    );
    expect(confirmedRes.deliveredTo).toHaveLength(11);
    expect(noChief.sendMessageToBot).toHaveBeenCalledTimes(11);
  });

  it("never delivers to archived/hidden bots or rejects empty tag target", async () => {
    const { routes, sendMessageToBot } = makeHarness({
      teamMapEnabled: true,
      teamMapBroadcastEnabled: true,
    });
    await expect(
      call(
        routes.teamMap.broadcast,
        { message: "@Hidden secret task" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(sendMessageToBot).not.toHaveBeenCalled();
  });
});
