import { call, ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "./router.js";

function actor(spaceId = "space-a") {
  return {
    spaceId,
    userId: "user-1",
    email: "owner@example.com",
    role: "owner" as const,
  };
}

function makeDeps(options: { enabled: boolean; runs?: unknown[] }): RouterDeps {
  return {
    env: {
      computerCostMeteringEnabled: options.enabled,
      agentRuntime: "pi",
      defaultProvider: "anthropic",
      defaultModel: "claude-sonnet-4-5",
      webOrigin: "http://localhost:5173",
      sandboxProvider: "docker",
      screenProxySecret: "secret-1234567890",
      adminEmails: [],
    },
    prisma: {
      computerRun: {
        findMany: vi.fn(async (args?: { where?: { spaceId?: string } }) =>
          (options.runs ?? []).filter(
            (r) => (r as { spaceId: string }).spaceId === args?.where?.spaceId,
          ),
        ),
      },
      computerExecutionLease: { findMany: vi.fn(async () => []) },
      bot: { findMany: vi.fn(async () => []) },
    },
  } as unknown as RouterDeps;
}

describe("usage.computerSummary RPC (F13)", () => {
  it("returns NOT_FOUND when COMPUTER_COST_METERING_ENABLED is false", async () => {
    const router = createRouter(makeDeps({ enabled: false }));
    await expect(
      call(router.usage.computerSummary, undefined, { context: { actor: actor() } } as never),
    ).rejects.toThrow(ORPCError);
  });

  it("scopes computer run totals strictly to the caller workspace", async () => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 3_600_000);
    const twoHoursAgo = new Date(now.getTime() - 2 * 3_600_000);

    const router = createRouter(
      makeDeps({
        enabled: true,
        runs: [
          {
            id: "run-a",
            spaceId: "space-a",
            computerId: "c1",
            kind: "docker",
            startedAt: oneHourAgo,
            endedAt: now,
            endReason: "idle",
          },
          {
            id: "run-b",
            spaceId: "space-b",
            computerId: "c2",
            kind: "e2b",
            startedAt: twoHoursAgo,
            endedAt: now,
            endReason: "stopped",
          },
        ],
      }),
    );

    const summary = await call(router.usage.computerSummary, undefined, {
      context: { actor: actor("space-a") },
    } as never);

    expect(summary.totalHours).toBe(1);
    expect(summary.byProvider.map((p) => p.kind)).toEqual(["docker"]);
    expect(summary.estimateOnly).toBe(true);
  });
});
