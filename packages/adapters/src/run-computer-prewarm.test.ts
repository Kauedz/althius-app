import type { PrismaClient } from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPrewarmCoordinator,
  isGraphicalToolName,
  lastRunUsedGraphicalTools,
  PREWARM_COOLDOWN_MS,
  readMaxConcurrentPrewarms,
  recordBotGraphicalToolUsage,
  resetPrewarmCooldownForTests,
} from "./run-computer.js";

beforeEach(() => {
  resetPrewarmCooldownForTests();
});

describe("F12 Prewarm v2 coordinator and heuristics", () => {
  it("enforces 1-per-2-minute cooldown per bot and releases after elapsed with fake clock", () => {
    let clock = 1_000_000;
    const coordinator = createPrewarmCoordinator({
      maxConcurrent: 4,
      now: () => clock,
    });

    expect(coordinator.reserve("bot-1")).toBe(true);
    coordinator.release();

    // Still inside 2-min window
    clock += PREWARM_COOLDOWN_MS - 1;
    expect(coordinator.reserve("bot-1")).toBe(false);

    // Other bot is not blocked by bot-1's cooldown
    expect(coordinator.reserve("bot-2")).toBe(true);
    coordinator.release();

    // Once 2 minutes have passed, bot-1 can warm again
    clock += 1;
    expect(coordinator.reserve("bot-1")).toBe(true);
    coordinator.release();
  });

  it("caps global active concurrent prewarms at COMPUTER_PREWARM_MAX_CONCURRENT (default 2)", () => {
    let clock = 1_000_000;
    const coordinator = createPrewarmCoordinator({
      maxConcurrent: readMaxConcurrentPrewarms(undefined),
      now: () => clock,
    });

    expect(readMaxConcurrentPrewarms(undefined)).toBe(2);
    expect(readMaxConcurrentPrewarms("0")).toBe(2);
    expect(readMaxConcurrentPrewarms("4")).toBe(4);

    expect(coordinator.reserve("bot-1")).toBe(true);
    expect(coordinator.reserve("bot-2")).toBe(true);
    expect(coordinator.activeCount()).toBe(2);

    // Third concurrent warm declines cleanly without throwing
    expect(coordinator.reserve("bot-3")).toBe(false);

    // Releasing one frees a slot for bot-3
    coordinator.release();
    clock += 100;
    expect(coordinator.reserve("bot-3")).toBe(true);
  });

  it("detects graphical tools from recorded run usage or thread events", async () => {
    expect(isGraphicalToolName("computer_act")).toBe(true);
    expect(isGraphicalToolName("browser_navigate")).toBe(true);
    expect(isGraphicalToolName("shell")).toBe(false);

    recordBotGraphicalToolUsage("bot-gfx", "computer_observe");
    recordBotGraphicalToolUsage("bot-cli", "shell");

    const prismaStub = {} as PrismaClient;
    expect(await lastRunUsedGraphicalTools(prismaStub, "bot-gfx")).toBe(true);
    expect(await lastRunUsedGraphicalTools(prismaStub, "bot-cli")).toBe(false);

    const prismaWithEvent = {
      threadEvent: {
        findFirst: vi.fn(async () => ({ payload: { toolName: "browser_snapshot" } })),
      },
    } as unknown as PrismaClient;
    expect(await lastRunUsedGraphicalTools(prismaWithEvent, "bot-db")).toBe(true);
  });
});
