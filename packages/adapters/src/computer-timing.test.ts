import { createLogger, createTestSink, installLogger } from "@althius/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isComputerTimingEnabled, timeComputerStep } from "./computer-timing.js";

describe("computer-timing", () => {
  const prevEnv = process.env.COMPUTER_TIMING_ENABLED;

  beforeEach(() => {
    delete process.env.COMPUTER_TIMING_ENABLED;
  });

  afterEach(() => {
    if (prevEnv === undefined) delete process.env.COMPUTER_TIMING_ENABLED;
    else process.env.COMPUTER_TIMING_ENABLED = prevEnv;
    installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
  });

  it("stays completely inactive by default without reading clock or logging", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", sinks: [sink] }));
    const now = vi.fn(() => 1000);

    expect(isComputerTimingEnabled()).toBe(false);
    const value = await timeComputerStep(
      "observe",
      { provider: "docker", computerId: "comp-1" },
      async () => "ok",
      { now },
    );

    expect(value).toBe("ok");
    expect(now).not.toHaveBeenCalled();
    expect(sink.events).toHaveLength(0);
  });

  it("logs computer.step_ms with simulated clock and extracted frame/action fields when enabled", async () => {
    process.env.COMPUTER_TIMING_ENABLED = "true";
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", sinks: [sink] }));
    let tick = 1_000;
    const now = () => {
      const current = tick;
      tick += 42;
      return current;
    };

    const result = await timeComputerStep(
      "act_total",
      {
        provider: "e2b",
        computerId: "comp-2",
        actionsPerCall: 3,
        roundtripsPerStep: 1,
      },
      async () => ({ frameBytes: 12_345, frameMime: "image/png" }),
      {
        now,
        extract: (out) => ({
          frameBytes: out.frameBytes,
          frameMime: out.frameMime,
        }),
      },
    );

    expect(result).toEqual({ frameBytes: 12_345, frameMime: "image/png" });
    expect(isComputerTimingEnabled()).toBe(true);
    expect(sink.events).toContainEqual(
      expect.objectContaining({
        message: "computer.step_ms",
        step: "act_total",
        durationMs: 42,
        provider: "e2b",
        "computer.id": "comp-2",
        "computer.step_ms": 42,
        "computer.frame_bytes": 12_345,
        "computer.frame_mime": "image/png",
        "computer.actions_per_call": 3,
        "computer.roundtrips_per_step": 1,
      }),
    );
  });
});
