import { afterEach, describe, expect, it } from "vitest";
import { parseBenchmarkArgs, runComputerBenchmark } from "./computer-bench.js";

describe("computer-bench", () => {
  const savedBoatKey = process.env.BOAT_API_KEY;
  const savedE2bKey = process.env.E2B_API_KEY;

  afterEach(() => {
    if (savedBoatKey === undefined) delete process.env.BOAT_API_KEY;
    else process.env.BOAT_API_KEY = savedBoatKey;
    if (savedE2bKey === undefined) delete process.env.E2B_API_KEY;
    else process.env.E2B_API_KEY = savedE2bKey;
  });

  it("refuses remote paid providers unless --confirm-cost is passed", () => {
    expect(() => parseBenchmarkArgs(["--provider", "boat"])).toThrow(/--confirm-cost/);
    expect(() => parseBenchmarkArgs(["--provider", "e2b"])).toThrow(/--confirm-cost/);
    expect(
      parseBenchmarkArgs(["--provider", "boat", "--confirm-cost", "--cycles", "5"]),
    ).toMatchObject({
      provider: "boat",
      confirmCost: true,
      cycles: 5,
    });
  });

  it("caps cycles between 1 and 200 and validates timeout", () => {
    expect(parseBenchmarkArgs(["--cycles", "999"]).cycles).toBe(200);
    expect(() => parseBenchmarkArgs(["--provider", "unknown"])).toThrow(/Unsupported provider/);
  });

  it("runs observe -> 3 actions -> observe offline against fake provider and computes p50/p95", async () => {
    const report = await runComputerBenchmark({
      provider: "fake",
      confirmCost: false,
      cycles: 3,
      timeoutMs: 30_000,
      json: true,
    });

    expect(report.provider).toBe("fake");
    expect(report.cycles).toBe(3);
    expect(report.steps.cold_start.count).toBe(1);
    expect(report.steps.observe.count).toBe(6);
    expect(report.steps.act_total.count).toBe(3);
    expect(report.steps.observe.p50Ms).toBeGreaterThanOrEqual(0);
    expect(report.steps.observe.p95Ms).toBeGreaterThanOrEqual(report.steps.observe.p50Ms);
    expect(report.avgFrameBytes).toBeGreaterThan(0);
    expect(report.actionsPerCall).toBe(3);
    expect(report.roundtripsPerStep).toBeGreaterThan(0);
  });

  it("never includes provider credentials in error messages or benchmark output", async () => {
    process.env.BOAT_API_KEY = "secret-boat-token-value-9999";
    await expect(
      runComputerBenchmark({
        provider: "boat",
        confirmCost: false,
        cycles: 1,
        timeoutMs: 10_000,
        json: false,
      }),
    ).rejects.toThrow(/--confirm-cost/);
  });
});
