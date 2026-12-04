import type { Actor } from "@althius/contracts";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouterContext } from "./context.js";
import { routinesRoutes } from "./routines.js";

const actorA: Actor = {
  userId: "user-1",
  spaceId: "space-a",
  email: "ada@example.com",
  isDeploymentOwner: false,
};

function makeHarness(automationsPageEnabled: boolean) {
  const findMany = vi.fn(async () => [
    {
      id: "rt-1",
      spaceId: "space-a",
      botId: "bot-1",
      userId: "user-1",
      name: "Morning brief",
      prompt: "Summarize leads",
      crons: ["0 9 * * 1-5"],
      timezone: "America/Sao_Paulo",
      active: true,
      notify: true,
      webhookEnabled: false,
      githubEnabled: false,
      messageProvider: null,
      modelProvider: null,
      modelId: null,
      thinkingLevel: null,
      watch: null,
      watchState: null,
      lastRunAt: new Date("2026-11-17T12:00:00.000Z"),
      nextRunAt: new Date("2026-11-18T12:00:00.000Z"),
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
      bot: { name: "Chief", color: "blue" },
      runs: [{ status: "completed" }],
    },
  ]);

  const runFindMany = vi.fn(async () => [
    {
      id: "run-1",
      routineId: "rt-1",
      status: "interrupted",
      createdAt: new Date("2026-11-17T12:00:00.000Z"),
      startedAt: new Date("2026-11-17T12:00:05.000Z"),
    },
    {
      id: "run-2",
      routineId: "rt-1",
      status: "canceled",
      createdAt: new Date("2026-11-18T12:00:00.000Z"),
      startedAt: null,
    },
  ]);

  const ctx = createRouterContext({
    prisma: { routine: { findMany }, run: { findMany: runFindMany } } as never,
    env: {
      automationsPageEnabled,
      agentRuntime: "pi",
      defaultProvider: "openai",
      defaultModel: "gpt-4o",
      webOrigin: "http://localhost:5173",
      screenProxySecret: "secret",
      sandboxProvider: "fake",
    },
  } as never);

  return { routes: routinesRoutes(ctx), findMany, runFindMany };
}

describe("routines.listSpace (F6)", () => {
  it("returns NOT_FOUND when AUTOMATIONS_PAGE_ENABLED is false", async () => {
    const { routes, findMany } = makeHarness(false);
    await expect(
      call(routes.routines.listSpace, undefined, { context: { actor: actorA } as never }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("queries user-accessible non-archived routines in a single query without N+1", async () => {
    const { routes, findMany } = makeHarness(true);
    const items = await call(routes.routines.listSpace, undefined, {
      context: { actor: actorA } as never,
    });

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          spaceId: "space-a",
          bot: {
            spaceId: "space-a",
            userId: "user-1",
            archivedAt: null,
          },
        },
      }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "rt-1",
      botName: "Chief",
      botColor: "blue",
      lastRunStatus: "completed",
      editable: true,
    });
  });
});

describe("routines.calendarRuns", () => {
  const range = { from: "2026-11-15T00:00:00.000Z", to: "2026-11-22T00:00:00.000Z" };

  it("returns NOT_FOUND when AUTOMATIONS_PAGE_ENABLED is false", async () => {
    const { routes, runFindMany } = makeHarness(false);
    await expect(
      call(routes.routines.calendarRuns, range, { context: { actor: actorA } as never }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(runFindMany).not.toHaveBeenCalled();
  });

  it("reads only the person's routine runs in the range, as calendar states", async () => {
    const { routes, runFindMany } = makeHarness(true);
    const runs = await call(routes.routines.calendarRuns, range, {
      context: { actor: actorA } as never,
    });
    expect(runFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          spaceId: "space-a",
          userId: "user-1",
          createdAt: { gte: new Date(range.from), lte: new Date(range.to) },
          routine: {
            spaceId: "space-a",
            userId: "user-1",
            bot: { userId: "user-1", archivedAt: null },
          },
        },
      }),
    );
    expect(runs).toEqual([
      { id: "run-1", routineId: "rt-1", at: "2026-11-17T12:00:05.000Z", status: "failed" },
      { id: "run-2", routineId: "rt-1", at: "2026-11-18T12:00:00.000Z", status: "completed" },
    ]);
  });

  it("refuses a range longer than a month grid", async () => {
    const { routes } = makeHarness(true);
    await expect(
      call(
        routes.routines.calendarRuns,
        { from: "2026-01-01T00:00:00.000Z", to: "2026-06-01T00:00:00.000Z" },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
