import type { ComputerObservation, SandboxProvider } from "@althius/adapter-kit";
import { clearTurnFrames, rememberTurnFrame } from "@althius/adapters";
import { call, ORPCError } from "@orpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "./router.js";

function makeActor(spaceId = "space-a", userId = "user-1") {
  return {
    spaceId,
    userId,
    email: "owner@example.com",
    role: "owner" as const,
  };
}

function makeObservation(data = "c2NyZWVu"): ComputerObservation {
  return {
    frameId: "f1",
    capturedAt: new Date().toISOString(),
    mimeType: "image/png",
    image: Uint8Array.from(Buffer.from(data, "base64")),
    width: 1280,
    height: 720,
  };
}

function makeDeps(overrides?: {
  screensGridEnabled?: boolean;
  sandbox?: Partial<SandboxProvider>;
  bots?: Array<{
    id: string;
    spaceId?: string;
    name: string;
    status: string;
    computer: Record<string, unknown> | null;
  }>;
}): RouterDeps {
  const bots = overrides?.bots ?? [];
  const now = new Date("2026-05-01T10:00:00.000Z");
  const sandbox: Partial<SandboxProvider> = {
    observe: vi.fn(async () => makeObservation()),
    ...(overrides?.sandbox ?? {}),
  };

  return {
    env: {
      screensGridEnabled: overrides?.screensGridEnabled ?? false,
      sandboxProvider: "boat",
      agentRuntime: "pi",
      defaultProvider: "anthropic",
      defaultModel: "claude-sonnet-4-5",
      webOrigin: "http://localhost:5173",
      screenProxySecret: "secret-1234567890",
      adminEmails: [],
    },
    sandbox: sandbox as SandboxProvider,
    prisma: {
      bot: {
        findMany: vi.fn(async (args?: { where?: { spaceId?: string; id?: { in?: string[] } } }) => {
          const requestedSpace = args?.where?.spaceId;
          const requestedIds = args?.where?.id?.in;
          return bots
            .filter(
              (b) =>
                (b.spaceId ?? "space-a") === requestedSpace &&
                (!requestedIds || requestedIds.includes(b.id)),
            )
            .map((b) => ({
              ...b,
              spaceId: b.spaceId ?? "space-a",
              userId: "user-1",
              archivedAt: null,
              color: "#111111",
              avatarSet: null,
              sectionId: null,
              parentBotId: null,
              fleetManagement: false,
              description: "",
              instructions: "",
              instructionHistory: [],
              notifyOnFinish: false,
              pinned: false,
              createdAt: now,
              updatedAt: now,
              runs:
                b.status === "running"
                  ? [{ status: "running", updatedAt: now, errorId: null }]
                  : [],
              thread: { id: `thread-${b.id}`, unread: false, messages: [] },
            }));
        }),
      },
      message: { findMany: vi.fn(async () => []) },
      run: { findMany: vi.fn(async () => []) },
      $queryRaw: vi.fn(async () => []),
      agent: {},
      computerExecutionLease: { findUnique: vi.fn(async () => null) },
    },
  } as unknown as RouterDeps;
}

afterEach(() => {
  clearTurnFrames();
});

describe("screens.frames RPC", () => {
  it("returns NOT_FOUND when SCREENS_GRID_ENABLED is false", async () => {
    const router = createRouter(makeDeps({ screensGridEnabled: false }));
    await expect(
      call(router.screens.frames, {}, { context: { actor: makeActor() } } as never),
    ).rejects.toThrow(ORPCError);
  });

  it("never exposes or captures heldForTakeover or stopped computers, and scopes strictly to actor space", async () => {
    const observe = vi.fn(async () => makeObservation("bGl2ZQ=="));
    const deps = makeDeps({
      screensGridEnabled: true,
      sandbox: { observe },
      bots: [
        {
          id: "bot-held",
          name: "Held Bot",
          status: "running",
          computer: {
            id: "comp-1",
            scope: "team",
            state: "running",
            providerRef: "sbx-1",
            kind: "boat",
            homeKey: "h1",
            controlHolder: "user",
            controlLeaseId: "lease-1",
            controlLeaseExpiresAt: new Date(Date.now() + 60_000),
          },
        },
        {
          id: "bot-off",
          name: "Sleeping Bot",
          status: "idle",
          computer: {
            id: "comp-2",
            scope: "team",
            state: "sleeping",
            providerRef: null,
            kind: "boat",
            homeKey: "h2",
            controlHolder: "agent",
            controlLeaseId: null,
            controlLeaseExpiresAt: null,
          },
        },
        {
          id: "bot-turn",
          name: "Working Bot",
          status: "running",
          computer: {
            id: "comp-3",
            scope: "team",
            state: "running",
            providerRef: "sbx-3",
            kind: "boat",
            homeKey: "h3",
            controlHolder: "agent",
            controlLeaseId: null,
            controlLeaseExpiresAt: null,
          },
        },
        {
          id: "foreign-bot-other-space",
          spaceId: "space-b",
          name: "Foreign Bot",
          status: "running",
          computer: {
            id: "comp-9",
            scope: "team",
            state: "running",
            providerRef: "sbx-9",
            kind: "boat",
            homeKey: "h9",
            controlHolder: "agent",
            controlLeaseId: null,
            controlLeaseExpiresAt: null,
          },
        },
      ],
    });
    rememberTurnFrame({ botId: "bot-turn", mimeType: "image/png", data: "dHVybi1pbWc=" });

    const router = createRouter(deps);
    const result = await call(
      router.screens.frames,
      { botIds: ["bot-held", "bot-off", "bot-turn", "foreign-bot-other-space"] },
      { context: { actor: makeActor("space-a") } } as never,
    );

    expect(result.frames.map((f) => f.botId)).toEqual(["bot-held", "bot-off", "bot-turn"]);
    expect(result.frames[0]).toMatchObject({
      botId: "bot-held",
      heldForTakeover: true,
      frameDataUrl: null,
    });
    expect(result.frames[1]).toMatchObject({
      botId: "bot-off",
      computerStatus: "asleep",
      frameDataUrl: null,
    });
    expect(result.frames[2]).toMatchObject({
      botId: "bot-turn",
      computerStatus: "working",
      fromTurn: true,
      frameDataUrl: "data:image/png;base64,dHVybi1pbWc=",
    });

    // Neither held, asleep, nor foreign-space computer triggered sandbox.observe
    expect(observe).not.toHaveBeenCalled();
  });
});
