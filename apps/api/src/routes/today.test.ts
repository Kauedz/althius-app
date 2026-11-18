import type { PrismaClient } from "@althius/db";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "../router.js";

function fakeDeps(assistantTodayViewEnabled: boolean) {
  const now = new Date("2026-11-18T12:00:00.000Z");
  const prisma = {
    bot: { findFirst: vi.fn(async () => ({ id: "bot-1" })) },
    scratchpadItem: {
      findMany: vi.fn(async () => [
        {
          id: "sp-1",
          botId: "bot-1",
          title: "Follow up proposal",
          status: "open",
          notes: "",
          dueAt: now,
          priority: "high",
          accountId: null,
          createdAt: now,
          updatedAt: now,
        },
      ]),
    },
    targetAccount: {
      findMany: vi.fn(async () => [
        {
          id: "acc-1",
          name: "Acme",
          domain: "acme.example",
          stage: "qualified",
          nextStepAt: now,
          nextStepNote: "Call CFO",
        },
      ]),
    },
    routine: {
      findMany: vi.fn(async () => [
        {
          id: "rt-1",
          botId: "bot-1",
          name: "Morning digest",
          nextRunAt: now,
          bot: { name: "Atlas" },
        },
      ]),
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    env: {
      assistantTodayViewEnabled,
      agentRuntime: "mock",
      defaultProvider: "anthropic",
      defaultModel: "claude",
      webOrigin: "http://localhost:5173",
    },
  } as unknown as RouterDeps;
}

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "owner@example.com",
  isDeploymentOwner: false,
};

describe("today.summary route", () => {
  it("returns NOT_FOUND when ASSISTANT_TODAY_VIEW_ENABLED is false", async () => {
    const router = createRouter(fakeDeps(false));
    await expect(
      call(router.today.summary, { botId: "bot-1" }, { context: { actor } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("aggregates due scratchpad items, account next steps, and upcoming routines when enabled", async () => {
    const router = createRouter(fakeDeps(true));
    const result = await call(router.today.summary, { botId: "bot-1" }, { context: { actor } });
    expect(result.scratchpad).toHaveLength(1);
    expect(result.accounts).toEqual([
      {
        id: "acc-1",
        name: "Acme",
        domain: "acme.example",
        stage: "qualified",
        nextStepAt: "2026-11-18T12:00:00.000Z",
        nextStepNote: "Call CFO",
      },
    ]);
    expect(result.routines).toEqual([
      {
        id: "rt-1",
        botId: "bot-1",
        botName: "Atlas",
        name: "Morning digest",
        nextRunAt: "2026-11-18T12:00:00.000Z",
      },
    ]);
  });
});
