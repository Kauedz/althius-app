import type { SandboxProvider } from "@althius/adapter-kit";
import { resetPrewarmCooldownForTests } from "@althius/adapters";
import { call, ORPCError } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "./router.js";

function actor(userId = "user-1", spaceId = "space-a") {
  return {
    spaceId,
    userId,
    email: `${userId}@example.com`,
    role: "owner" as const,
  };
}

function makeDeps(overrides?: {
  assistantPrewarmComputer?: boolean;
  computerPrewarmV2Enabled?: boolean;
  bots?: Array<{ id: string; userId: string; spaceId: string; state: string }>;
  connectScreen?: SandboxProvider["connectScreen"];
  provision?: () => never;
}): RouterDeps {
  const bots = overrides?.bots ?? [];
  const sandbox: Partial<SandboxProvider> = {
    describe: () =>
      ({
        id: "boat",
        capabilities: { graphical: true },
      }) as never,
    connectScreen:
      overrides?.connectScreen ??
      (vi.fn(async () => ({
        url: "https://vnc.local",
        mimeType: "text/html",
        close: async () => undefined,
      })) as unknown as SandboxProvider["connectScreen"]),
  };

  return {
    env: {
      assistantPrewarmComputer: overrides?.assistantPrewarmComputer ?? true,
      computerPrewarmV2Enabled: overrides?.computerPrewarmV2Enabled ?? true,
      computerPrewarmMaxConcurrent: 2,
      agentRuntime: "pi",
      defaultProvider: "anthropic",
      defaultModel: "claude-sonnet-4-5",
      webOrigin: "http://localhost:5173",
      sandboxProvider: "boat",
      screenProxySecret: "secret-1234567890",
      adminEmails: [],
    },
    sandbox: sandbox as SandboxProvider,
    prisma: {
      bot: {
        findFirst: vi.fn(
          async (args: { where: { id: string; spaceId: string; userId: string } }) => {
            const match = bots.find(
              (b) =>
                b.id === args.where.id &&
                b.spaceId === args.where.spaceId &&
                b.userId === args.where.userId,
            );
            if (!match) return null;
            return { id: match.id, computer: { id: `comp-${match.id}`, state: match.state } };
          },
        ),
      },
      computer: {
        findUniqueOrThrow: vi.fn(async () => {
          if (overrides?.provision) return overrides.provision();
          throw new Error("simulated provision error");
        }),
      },
      computerExecutionLease: { findUnique: vi.fn(async () => null) },
      threadEvent: { findFirst: vi.fn(async () => null) },
    },
  } as unknown as RouterDeps;
}

beforeEach(() => {
  resetPrewarmCooldownForTests();
});

describe("computer.warm RPC (F12)", () => {
  it("is a no-op when COMPUTER_PREWARM_V2_ENABLED is false", async () => {
    const router = createRouter(
      makeDeps({
        computerPrewarmV2Enabled: false,
        bots: [{ id: "bot-1", userId: "user-1", spaceId: "space-a", state: "sleeping" }],
      }),
    );
    const result = await call(router.computer.warm, { botId: "bot-1", reason: "panel" }, {
      context: { actor: actor("user-1", "space-a") },
    } as never);
    expect(result).toEqual({ warmed: false, graphical: false });
  });

  it("refuses to wake a computer that belongs to a different owner or space", async () => {
    const router = createRouter(
      makeDeps({
        bots: [{ id: "bot-other", userId: "user-2", spaceId: "space-a", state: "sleeping" }],
      }),
    );
    await expect(
      call(router.computer.warm, { botId: "bot-other", reason: "composer" }, {
        context: { actor: actor("user-1", "space-a") },
      } as never),
    ).rejects.toThrow(ORPCError);
  });

  it("does not fail the request when background prewarm rejects, and enforces 1-per-2m throttle", async () => {
    const router = createRouter(
      makeDeps({
        bots: [{ id: "bot-1", userId: "user-1", spaceId: "space-a", state: "sleeping" }],
      }),
    );

    const first = await call(router.computer.warm, { botId: "bot-1", reason: "composer" }, {
      context: { actor: actor("user-1", "space-a") },
    } as never);
    expect(first).toEqual({ warmed: true, graphical: false });

    // Immediate second warm (panel or composer) within 2 minutes is throttled
    const second = await call(router.computer.warm, { botId: "bot-1", reason: "panel" }, {
      context: { actor: actor("user-1", "space-a") },
    } as never);
    expect(second).toEqual({ warmed: false, graphical: false });

    await new Promise((r) => setTimeout(r, 10));
  });
});
