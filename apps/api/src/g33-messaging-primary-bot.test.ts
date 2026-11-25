import { PRIMARY_BOT_SPAWN_KEY } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { redeemMessagingLinkCode } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import {
  createMessagingInboundHandler,
  type MessagingInboundDeps,
  resolveInboundOrchestratorBotId,
} from "./messaging-inbound.js";

const signupPolicy = { signupsEnabled: undefined, signupAllowlist: undefined };

function buildInboundDeps(options: {
  provider: "whatsapp" | "telegram";
  identitySpaceId: string;
  identityBotId: string;
  bots: Array<{ id: string; spaceId: string; spawnKey: string | null; archivedAt: Date | null }>;
  isGroup?: boolean;
}) {
  const identity = {
    id: "mi-g33",
    provider: options.provider,
    address: options.provider === "whatsapp" ? "+5511999990000" : "tg-user-42",
    dmThreadId: "dm-1",
    userId: "user-1",
    spaceId: options.identitySpaceId,
    botId: options.identityBotId,
    verifiedAt: null,
    lastInboundAt: null,
    outboundSinceInbound: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sendUserMessage = vi.fn(async () => ({
    messageId: "msg-1",
    runId: "run-1",
    taskId: "task-1",
    seq: 1,
  }));
  const enqueue = vi.fn(async () => undefined);

  const channel = {
    id: "ch-g33",
    provider: options.provider,
    threadId: `${options.provider}:group-1`,
    name: "Comercial",
    introPostedAt: new Date(),
  };

  const approvedMember = {
    id: "cm-1",
    channelId: channel.id,
    address: identity.address,
    identityId: identity.id,
    status: "approved",
  };

  const prisma = {
    bot: {
      findFirst: vi.fn(
        async ({ where }: { where: { spaceId: string; spawnKey?: string; archivedAt?: null } }) =>
          options.bots.find(
            (b) =>
              b.spaceId === where.spaceId &&
              (where.spawnKey === undefined || b.spawnKey === where.spawnKey) &&
              b.archivedAt === null,
          ) ?? null,
      ),
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          options.bots.find((b) => b.id === where.id) ?? null,
      ),
    },
    messagingIdentity: {
      findUnique: vi.fn(async () => identity),
      update: vi.fn(async () => identity),
    },
    messagingChannel: {
      upsert: vi.fn(async () => channel),
      update: vi.fn(async () => channel),
    },
    messagingChannelMember: {
      findUnique: vi.fn(async () => approvedMember),
      findMany: vi.fn(async () => [approvedMember]),
      update: vi.fn(async () => approvedMember),
      updateMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async () => approvedMember),
    },
    thread: {
      findFirst: vi.fn(async ({ where }: { where: { botId: string } }) => ({
        id: `thread-of-${where.botId}`,
        botId: where.botId,
      })),
    },
    routine: {
      findMany: vi.fn(async () => []),
    },
    user: {
      findUnique: vi.fn(async () => ({ id: "user-1", name: "Alex" })),
    },
    messagingOutbound: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
  } as unknown as PrismaClient;

  const deps: MessagingInboundDeps = {
    prisma,
    events: { sendUserMessage, notify: vi.fn(async () => undefined) },
    jobs: { enqueue },
    provision: vi.fn(),
    openSignup: false,
    signupPolicy,
  };

  return { deps, prisma, sendUserMessage, enqueue };
}

describe("G33 — WhatsApp/Telegram entram exclusivamente pelo orquestrador principal", () => {
  it("redireciona mensagem 1:1 do WhatsApp ligada a bot especialista para o orquestrador principal do mesmo spaceId", async () => {
    const { deps, sendUserMessage } = buildInboundDeps({
      provider: "whatsapp",
      identitySpaceId: "space-a",
      identityBotId: "bot-prospector-a",
      bots: [
        {
          id: "bot-prospector-a",
          spaceId: "space-a",
          spawnKey: "specialist:prospector",
          archivedAt: null,
        },
        { id: "bot-orb-a", spaceId: "space-a", spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
        { id: "bot-orb-b", spaceId: "space-b", spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
      ],
    });

    const handler = createMessagingInboundHandler(deps);
    await handler({
      type: "message",
      provider: "whatsapp",
      handle: "wa-1",
      threadId: "wa:dm:1",
      from: "+5511999990000",
      fromLabel: null,
      channelName: null,
      mediaUrl: null,
      isDirect: true,
      participants: ["+5511999990000"],
      content: "Busque 10 empresas de logística em SP",
    });

    expect(sendUserMessage).toHaveBeenCalledTimes(1);
    expect(sendUserMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: "space-a",
        botId: "bot-orb-a",
        threadId: "thread-of-bot-orb-a",
      }),
    );
  });

  it("redireciona mensagem 1:1 do Telegram e mantém isolamento estrito por spaceId", async () => {
    const { deps, sendUserMessage } = buildInboundDeps({
      provider: "telegram",
      identitySpaceId: "space-b",
      identityBotId: "bot-cadence-b",
      bots: [
        { id: "bot-orb-a", spaceId: "space-a", spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
        {
          id: "bot-cadence-b",
          spaceId: "space-b",
          spawnKey: "specialist:cadence",
          archivedAt: null,
        },
        { id: "bot-orb-b", spaceId: "space-b", spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
      ],
    });

    const handler = createMessagingInboundHandler(deps);
    await handler({
      type: "message",
      provider: "telegram",
      handle: "tg-1",
      threadId: "tg:dm:42",
      from: "tg-user-42",
      fromLabel: null,
      channelName: null,
      mediaUrl: null,
      isDirect: true,
      participants: ["tg-user-42"],
      content: "Qual o status do pipeline hoje?",
    });

    expect(sendUserMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: "space-b",
        botId: "bot-orb-b",
        threadId: "thread-of-bot-orb-b",
      }),
    );
  });

  it("redireciona mensagens de grupo no WhatsApp para o orquestrador principal e nunca para o especialista", async () => {
    const { deps, sendUserMessage } = buildInboundDeps({
      provider: "whatsapp",
      identitySpaceId: "space-a",
      identityBotId: "bot-researcher-a",
      bots: [
        {
          id: "bot-researcher-a",
          spaceId: "space-a",
          spawnKey: "specialist:research",
          archivedAt: null,
        },
        { id: "bot-orb-a", spaceId: "space-a", spawnKey: PRIMARY_BOT_SPAWN_KEY, archivedAt: null },
      ],
      isGroup: true,
    });

    const handler = createMessagingInboundHandler(deps);
    await handler({
      type: "message",
      provider: "whatsapp",
      handle: "wa-grp-1",
      threadId: "whatsapp:group-1",
      channelName: "Comercial",
      from: "+5511999990000",
      fromLabel: null,
      mediaUrl: null,
      isDirect: false,
      participants: ["+5511999990000"],
      content: "Orbe, prepara a cadência da Acme",
    });

    expect(sendUserMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: "space-a",
        botId: "bot-orb-a",
        threadId: "thread-of-bot-orb-a",
      }),
    );
  });

  it("nunca cruza tenants ao resolver o orquestrador principal", async () => {
    const prisma = {
      bot: {
        findFirst: vi.fn(async ({ where }: { where: { spaceId: string; spawnKey: string } }) =>
          where.spaceId === "space-other"
            ? { id: "bot-orb-other", spawnKey: PRIMARY_BOT_SPAWN_KEY }
            : null,
        ),
      },
    } as unknown as PrismaClient;

    const resolved = await resolveInboundOrchestratorBotId(prisma, {
      spaceId: "space-a",
      botId: "bot-fallback-a",
    });
    expect(resolved).toBe("bot-fallback-a");
  });

  it("redeemMessagingLinkCode vincula sempre ao orquestrador principal do spaceId mesmo se o código apontava para um especialista", async () => {
    const createdData: Array<Record<string, unknown>> = [];
    const tx = {
      messagingLinkCode: {
        deleteMany: vi.fn(async () => ({ count: 1 })),
      },
      bot: {
        findFirst: vi.fn(async () => ({ id: "bot-orb-a" })),
      },
      messagingIdentity: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          createdData.push(data);
          return { id: "mi-new", ...data };
        }),
      },
    };
    const prisma = {
      messagingLinkCode: {
        findUnique: vi.fn(async () => ({
          id: "code-1",
          code: "ABCD2345",
          userId: "user-1",
          spaceId: "space-a",
          botId: "bot-specialist-a",
          expiresAt: new Date(Date.now() + 60_000),
        })),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const redeemed = await redeemMessagingLinkCode(prisma, {
      code: "ABCD2345",
      provider: "telegram",
      address: "tg-42",
      dmThreadId: "tg:dm:42",
    });

    expect(redeemed?.botId).toBe("bot-orb-a");
    expect(createdData[0]?.botId).toBe("bot-orb-a");
  });
});
