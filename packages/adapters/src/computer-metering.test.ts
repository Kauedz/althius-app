import type { PrismaClient } from "@althius/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertWorkspaceUnderComputerCap,
  ComputerWorkspaceCapError,
  loadWorkspaceComputerSummary,
  maybeLogLowComputerCredit,
  resetComputerCreditAlertLogForTests,
} from "./computer-metering.js";

function makePrisma(runs: unknown[]): PrismaClient {
  return {
    computerRun: {
      findMany: vi.fn(async () => runs),
    },
    computerExecutionLease: {
      findMany: vi.fn(async () => [{ computerId: "comp-1", botId: "bot-1" }]),
    },
    bot: {
      findMany: vi.fn(async () => [{ id: "bot-1", name: "Researcher" }]),
    },
  } as unknown as PrismaClient;
}

beforeEach(() => {
  resetComputerCreditAlertLogForTests();
});

describe("F13 workspace computer cap and low-credit alerting", () => {
  it("does nothing when COMPUTER_COST_METERING_ENABLED is false", async () => {
    const prisma = makePrisma([
      {
        id: "r1",
        computerId: "comp-1",
        kind: "e2b",
        startedAt: new Date("2026-05-01T00:00:00.000Z"),
        endedAt: new Date("2026-05-10T00:00:00.000Z"),
        endReason: "idle",
      },
    ]);

    await expect(
      assertWorkspaceUnderComputerCap(prisma, {
        spaceId: "space-a",
        now: new Date("2026-05-11T00:00:00.000Z"),
        env: {
          COMPUTER_COST_METERING_ENABLED: "false",
          COMPUTER_SPACE_HOURS_CAP_MONTH: "1",
        },
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses start/resume when workspace exceeds monthly hours or cost cap", async () => {
    const now = new Date("2026-05-15T12:00:00.000Z");
    const prisma = makePrisma([
      {
        id: "r1",
        computerId: "comp-1",
        kind: "boat",
        startedAt: new Date("2026-05-15T00:00:00.000Z"),
        endedAt: new Date("2026-05-15T10:00:00.000Z"), // 10 hours
        endReason: "idle",
      },
    ]);

    await expect(
      assertWorkspaceUnderComputerCap(prisma, {
        spaceId: "space-a",
        now,
        env: {
          COMPUTER_COST_METERING_ENABLED: "true",
          COMPUTER_SPACE_HOURS_CAP_MONTH: "10",
        },
      }),
    ).rejects.toThrow(ComputerWorkspaceCapError);

    await expect(
      assertWorkspaceUnderComputerCap(prisma, {
        spaceId: "space-a",
        now,
        env: {
          COMPUTER_COST_METERING_ENABLED: "true",
          COMPUTER_RATES_JSON: JSON.stringify({ boat: { usdPerHour: 1 } }),
          COMPUTER_SPACE_COST_CAP_USD_MONTH: "5",
        },
      }),
    ).rejects.toThrow(ComputerWorkspaceCapError);
  });

  it("fails open without blocking execution when reading computer runs errors", async () => {
    const failingPrisma = {
      computerRun: {
        findMany: vi.fn(async () => {
          throw new Error("temporary db timeout");
        }),
      },
    } as unknown as PrismaClient;

    await expect(
      assertWorkspaceUnderComputerCap(failingPrisma, {
        spaceId: "space-a",
        env: {
          COMPUTER_COST_METERING_ENABLED: "true",
          COMPUTER_SPACE_HOURS_CAP_MONTH: "1",
        },
      }),
    ).resolves.toBeUndefined();
  });

  it("loads monthly summary with approximate bot attribution and logs low-credit once per UTC day", async () => {
    const now = new Date("2026-05-05T12:00:00.000Z");
    const prisma = makePrisma([
      {
        id: "r1",
        computerId: "comp-1",
        kind: "boat",
        startedAt: new Date("2026-05-01T00:00:00.000Z"),
        endedAt: new Date("2026-05-04T09:00:00.000Z"), // 81h
        endReason: "idle",
      },
    ]);

    const summary = await loadWorkspaceComputerSummary(prisma, "space-a", {
      now,
      env: {
        COMPUTER_COST_METERING_ENABLED: "true",
        COMPUTER_RATES_JSON: JSON.stringify({ boat: { usdPerHour: 1 } }),
        E2B_CREDIT_BUDGET_USD: "100",
        COMPUTER_CREDIT_ALERT_PERCENT: "20",
      },
    });

    expect(summary.totalHours).toBe(81);
    expect(summary.totalCostUsd).toBe(81);
    expect(summary.byBot[0]).toMatchObject({
      botId: "bot-1",
      botName: "Researcher",
      approximate: true,
    });
    expect(summary.creditBudget?.lowCredit).toBe(true);

    // Second check on the same UTC day does not re-emit alert; next UTC day can alert again
    expect(maybeLogLowComputerCredit("space-a", summary, now)).toBe(false);
    expect(
      maybeLogLowComputerCredit("space-a", summary, new Date("2026-05-06T00:05:00.000Z")),
    ).toBe(true);
  });
});
