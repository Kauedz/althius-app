import { describe, expect, it } from "vitest";
import {
  clipRunToWindowMs,
  estimateComputerCostUsd,
  evaluateComputerWorkspaceCap,
  parseComputerRates,
  resolveRateSpec,
  SIX_HOURS_MS,
  summarizeMonthlyComputerUsage,
  utcMonthWindow,
} from "./computer-cost.js";

describe("F13 pure computer-cost calculation", () => {
  it("computes E2B resource-formula rates, Boat hourly rates, Docker 0, and missing rates as hours only", () => {
    const rates = parseComputerRates(
      JSON.stringify({
        docker: { usdPerHour: 0 },
        e2b: { usdPerVcpuSecond: 0.000014, usdPerGibSecond: 0.0000045, vcpu: 2, gib: 4 },
        boat: { default: { usdPerHour: 0.036 } },
      }),
    );

    const oneHourMs = 3_600_000;
    // E2B: (2 * 0.000014 + 4 * 0.0000045) * 3600 = (0.000028 + 0.000018) * 3600 = 0.000046 * 3600 = 0.1656
    expect(
      estimateComputerCostUsd(oneHourMs, resolveRateSpec(parseComputerRates("{}"), "e2b")),
    ).toBeNull();
    const now = new Date("2026-05-15T12:00:00.000Z");

    const summary = summarizeMonthlyComputerUsage(
      [
        {
          id: "r1",
          computerId: "c1",
          kind: "e2b",
          startedAt: new Date("2026-05-15T10:00:00.000Z"),
          endedAt: new Date("2026-05-15T11:00:00.000Z"),
          endReason: "idle",
          botId: "bot-1",
          botName: "Researcher",
        },
        {
          id: "r2",
          computerId: "c2",
          kind: "boat",
          startedAt: new Date("2026-05-15T10:00:00.000Z"),
          endedAt: new Date("2026-05-15T11:00:00.000Z"),
          endReason: "stopped",
        },
        {
          id: "r3",
          computerId: "c3",
          kind: "docker",
          startedAt: new Date("2026-05-15T10:00:00.000Z"),
          endedAt: new Date("2026-05-15T11:00:00.000Z"),
          endReason: "idle",
        },
        {
          id: "r4",
          computerId: "c4",
          kind: "unpriced_provider",
          startedAt: new Date("2026-05-15T10:00:00.000Z"),
          endedAt: new Date("2026-05-15T11:00:00.000Z"),
          endReason: "stopped",
        },
      ],
      { rates, now, creditBudgetUsd: 100, creditAlertPercent: 20 },
    );

    expect(summary.totalHours).toBe(4);
    expect(summary.totalCostUsd).toBe(0.2016); // 0.1656 + 0.036 + 0

    const e2b = summary.byProvider.find((p) => p.kind === "e2b");
    expect(e2b).toMatchObject({ hours: 1, costUsd: 0.1656, hasRate: true });

    const boat = summary.byProvider.find((p) => p.kind === "boat");
    expect(boat).toMatchObject({ hours: 1, costUsd: 0.036, hasRate: true });

    const docker = summary.byProvider.find((p) => p.kind === "docker");
    expect(docker).toMatchObject({ hours: 1, costUsd: 0, hasRate: true });

    const unknown = summary.byProvider.find((p) => p.kind === "unpriced_provider");
    expect(unknown).toMatchObject({ hours: 1, costUsd: null, hasRate: false });

    expect(summary.byBot).toEqual([
      { botId: "bot-1", botName: "Researcher", hours: 1, costUsd: 0.1656, approximate: true },
    ]);
  });

  it("splits runs crossing UTC month boundary accurately and highlights open runs >6h", () => {
    const startPrevMonth = new Date("2026-04-30T23:00:00.000Z");
    const endNextMonth = new Date("2026-05-01T02:00:00.000Z");
    const mayWindow = utcMonthWindow(new Date("2026-05-10T00:00:00.000Z"));

    const msInMay = clipRunToWindowMs(
      startPrevMonth,
      endNextMonth,
      mayWindow.start,
      mayWindow.end,
      new Date("2026-05-10T00:00:00.000Z"),
    );
    expect(msInMay).toBe(2 * 3_600_000);

    const now = new Date("2026-05-01T09:00:00.000Z");
    const longOpenStart = new Date(now.getTime() - SIX_HOURS_MS - 60_000);
    const summary = summarizeMonthlyComputerUsage(
      [
        {
          id: "open-long",
          computerId: "c1",
          kind: "e2b",
          startedAt: longOpenStart,
          endedAt: null,
          endReason: null,
        },
      ],
      { now },
    );

    expect(summary.openRunsOver6h).toHaveLength(1);
    expect(summary.openRunsOver6h[0]?.id).toBe("open-long");
    expect(summary.totalCostUsd).toBeNull();
  });

  it("evaluates workspace hours/cost caps and credit low alert threshold", () => {
    expect(
      evaluateComputerWorkspaceCap({
        hoursUsed: 9,
        costUsdUsed: 4,
        hoursCapMonth: 10,
        costCapUsdMonth: 5,
      }),
    ).toEqual({ allowed: true });

    expect(
      evaluateComputerWorkspaceCap({
        hoursUsed: 10,
        costUsdUsed: 2,
        hoursCapMonth: 10,
        costCapUsdMonth: 0,
      }),
    ).toEqual({ allowed: false, reason: "hours_cap" });

    expect(
      evaluateComputerWorkspaceCap({
        hoursUsed: 2,
        costUsdUsed: 5.5,
        hoursCapMonth: 0,
        costCapUsdMonth: 5,
      }),
    ).toEqual({ allowed: false, reason: "cost_cap" });

    const rates = parseComputerRates(JSON.stringify({ boat: { usdPerHour: 1 } }));
    const now = new Date("2026-05-05T12:00:00.000Z");
    const low = summarizeMonthlyComputerUsage(
      [
        {
          id: "r1",
          computerId: "c1",
          kind: "boat",
          startedAt: new Date("2026-05-01T00:00:00.000Z"),
          endedAt: new Date("2026-05-04T09:00:00.000Z"), // 81h => $81 out of $100 -> 19% remaining <= 20%
          endReason: "idle",
        },
      ],
      { rates, now, creditBudgetUsd: 100, creditAlertPercent: 20 },
    );

    expect(low.creditBudget).toMatchObject({
      budgetUsd: 100,
      estimatedSpentUsd: 81,
      remainingUsd: 19,
      remainingPercent: 19,
      lowCredit: true,
      estimateOnly: true,
    });
  });
});
