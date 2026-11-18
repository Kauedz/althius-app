/*
 * Adapted from OpenMausBot (https://github.com/openmaus/openmausbot)
 * File: server/computer-frames.test.ts
 * Commit: 5e7c989fa81d7a931b1741686bfda1c79ae2f7a0
 * License: Apache-2.0
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  clearTurnFrames,
  IDLE_CAPTURE_MS,
  rememberTurnFrame,
  type ScreenFramesClock,
  ScreenFramesCoordinator,
  type ScreenFrameTarget,
  screenFrameHash,
  settledFrameIsNews,
  WATCHDOG_MS,
  WORKING_CAPTURE_MS,
} from "./screen-frames.js";

function createFakeClock(initialMs = 1_700_000_000_000) {
  let current = initialMs;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();

  const clock: ScreenFramesClock = {
    now: () => current,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: current + Math.max(0, ms), fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (handle) => {
      timers.delete(handle as unknown as number);
    },
  };

  return {
    clock,
    now: () => current,
    advanceBy(ms: number) {
      current += ms;
      for (const [id, entry] of [...timers.entries()]) {
        if (entry.at <= current) {
          timers.delete(id);
          entry.fn();
        }
      }
    },
    pendingCount: () => timers.size,
  };
}

function makeTarget(
  overrides: Partial<ScreenFrameTarget> = {},
): ScreenFrameTarget & { capture: ReturnType<typeof vi.fn<ScreenFrameTarget["capture"]>> } {
  const capture =
    (overrides.capture as ReturnType<typeof vi.fn<ScreenFrameTarget["capture"]>> | undefined) ??
    vi.fn<ScreenFrameTarget["capture"]>(async () => ({
      mimeType: "image/png",
      data: "ZmFrZS1wbmc=",
    }));
  return {
    spaceId: "space-1",
    botId: "bot-1",
    computerId: "comp-1",
    providerKey: "boat",
    workStatus: "working",
    computerState: "running",
    hasProviderRef: true,
    heldForTakeover: false,
    ...overrides,
    capture,
  };
}

afterEach(() => {
  clearTurnFrames();
});

describe("screen-frames hash gate", () => {
  it("reports news only when the frame hash changes", () => {
    const h1 = screenFrameHash("frame-a");
    const h2 = screenFrameHash("frame-b");
    expect(settledFrameIsNews(null, h1)).toBe(true);
    expect(settledFrameIsNews(h1, h1)).toBe(false);
    expect(settledFrameIsNews(h1, h2)).toBe(true);
  });
});

describe("ScreenFramesCoordinator", () => {
  it("captures while watched and stops automatically once the 6s watchdog expires", async () => {
    const fake = createFakeClock();
    const coordinator = new ScreenFramesCoordinator({ clock: fake.clock });
    const target = makeTarget({ workStatus: "working" });

    coordinator.observe([target]);
    await coordinator.tickAll();
    expect(target.capture).toHaveBeenCalledTimes(1);

    // Advance past WORKING_CAPTURE_MS while watchdog (6s) is still active
    fake.advanceBy(WORKING_CAPTURE_MS);
    await Promise.resolve();
    expect(target.capture).toHaveBeenCalledTimes(2);

    // Without another observe() poll, watchdog expires at WATCHDOG_MS (6s)
    fake.advanceBy(WATCHDOG_MS + 100);
    await coordinator.tickAll();
    const callsAfterExpiry = target.capture.mock.calls.length;
    fake.advanceBy(WORKING_CAPTURE_MS * 2);
    await coordinator.tickAll();
    expect(target.capture).toHaveBeenCalledTimes(callsAfterExpiry);
    coordinator.dispose();
  });

  it("never captures when heldForTakeover is true or when computer is asleep/off", async () => {
    const fake = createFakeClock();
    const coordinator = new ScreenFramesCoordinator({ clock: fake.clock });
    const held = makeTarget({ botId: "bot-held", heldForTakeover: true });
    const asleep = makeTarget({ botId: "bot-asleep", computerState: "sleeping" });
    const off = makeTarget({ botId: "bot-off", computerState: "stopped" });

    const out = coordinator.observe([held, asleep, off]);
    await coordinator.tickAll();

    expect(held.capture).not.toHaveBeenCalled();
    expect(asleep.capture).not.toHaveBeenCalled();
    expect(off.capture).not.toHaveBeenCalled();

    expect(out.get("bot-held")).toMatchObject({
      heldForTakeover: true,
      frameDataUrl: null,
    });
    expect(out.get("bot-asleep")).toMatchObject({
      computerStatus: "asleep",
      frameDataUrl: null,
    });
    expect(out.get("bot-off")).toMatchObject({
      computerStatus: "off",
      frameDataUrl: null,
    });
    coordinator.dispose();
  });

  it("enforces per-provider concurrency=3 and isolates separate providers", async () => {
    const fake = createFakeClock();
    const coordinator = new ScreenFramesCoordinator({ clock: fake.clock });

    let releaseSlow!: () => void;
    const slowBlocker = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const slowTargets = Array.from({ length: 4 }, (_, i) =>
      makeTarget({
        botId: `boat-${i}`,
        computerId: `c-boat-${i}`,
        providerKey: "boat",
        capture: vi.fn(async () => {
          await slowBlocker;
          return { mimeType: "image/png", data: "AAAA" };
        }),
      }),
    );
    const fastOtherProvider = makeTarget({
      botId: "e2b-1",
      computerId: "c-e2b-1",
      providerKey: "e2b",
    });

    coordinator.observe([...slowTargets, fastOtherProvider]);
    const tickPromise = coordinator.tickAll();
    await Promise.resolve();

    // boat capped at MAX_CONCURRENT_FRAMES = 3, while e2b runs immediately without waiting for boat
    const boatCalls = slowTargets.filter((t) => t.capture.mock.calls.length > 0).length;
    expect(boatCalls).toBe(3);
    expect(fastOtherProvider.capture).toHaveBeenCalledTimes(1);

    releaseSlow();
    await tickPromise;
    coordinator.dispose();
  });

  it("uses 4s cadence for working bots, 30s cadence for idle bots, and backs off up to 120s on errors", async () => {
    const fake = createFakeClock();
    const coordinator = new ScreenFramesCoordinator({ clock: fake.clock });

    const idleTarget = makeTarget({ botId: "idle-bot", workStatus: "idle" });
    coordinator.observe([idleTarget]);
    await coordinator.tickAll();
    expect(idleTarget.capture).toHaveBeenCalledTimes(1);

    // Keep watch alive past 4s (< 30s): idle bot does NOT recapture yet
    fake.advanceBy(WORKING_CAPTURE_MS);
    coordinator.observe([idleTarget]);
    await coordinator.tickAll();
    expect(idleTarget.capture).toHaveBeenCalledTimes(1);

    // Reach 30s while keeping watch alive
    fake.advanceBy(IDLE_CAPTURE_MS - WORKING_CAPTURE_MS);
    coordinator.observe([idleTarget]);
    await coordinator.tickAll();
    expect(idleTarget.capture).toHaveBeenCalledTimes(2);

    // Failing target backs off exponentially starting at 5s up to 120s
    const failing = makeTarget({
      botId: "fail-bot",
      workStatus: "working",
      capture: vi.fn<ScreenFrameTarget["capture"]>().mockRejectedValue(new Error("boom")),
    });
    coordinator.observe([failing]);
    await coordinator.tickAll();
    expect(failing.capture).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 5; i++) {
      const expectedBackoff = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** i);
      // Keep the 6s viewer watchdog alive every 4s until right before backoff expires
      let elapsed = 0;
      while (elapsed + 4_000 < expectedBackoff) {
        fake.advanceBy(4_000);
        elapsed += 4_000;
        coordinator.observe([failing]);
        await Promise.resolve();
      }
      const remaining = expectedBackoff - elapsed;
      if (remaining > 100) {
        fake.advanceBy(remaining - 100);
        await Promise.resolve();
      }
      expect(failing.capture).toHaveBeenCalledTimes(i + 1);
      // Cross the exact backoff boundary -> pump retries once
      fake.advanceBy(100);
      await Promise.resolve();
      await Promise.resolve();
      expect(failing.capture).toHaveBeenCalledTimes(i + 2);
    }

    const debug = coordinator.schedulerFor("boat").getDebugState("space-1", "fail-bot");
    expect(debug?.failures).toBe(6);
    coordinator.dispose();
  });

  it("omits frameDataUrl when client already knows matching frameHash and reuses rememberTurnFrame", async () => {
    const fake = createFakeClock();
    const coordinator = new ScreenFramesCoordinator({
      clock: fake.clock,
      formatFrame: async (raw) => ({ mimeType: "image/jpeg", data: `${raw.data}-jpeg` }),
    });

    const target = makeTarget({ botId: "turn-bot" });
    rememberTurnFrame(
      { botId: "turn-bot", mimeType: "image/png", data: "dHVybi1wbmd=" },
      fake.now(),
    );

    const first = coordinator.observe([target]).get("turn-bot")!;
    expect(first.fromTurn).toBe(true);
    expect(first.unchanged).toBe(false);
    expect(first.frameDataUrl).toBe("data:image/png;base64,dHVybi1wbmd=");
    expect(first.frameHash).toBeTruthy();

    // Poll with knownHashes matching turn frame -> unchanged true, frameDataUrl omitted
    const second = coordinator.observe([target], { "turn-bot": first.frameHash! }).get("turn-bot")!;
    expect(second.unchanged).toBe(true);
    expect(second.frameDataUrl).toBeNull();
    // Since turn frame refreshed nextCaptureAtMs, background tick did not hit capture yet
    await coordinator.tickAll();
    expect(target.capture).not.toHaveBeenCalled();

    // After cadence passes without new turn frame, scheduled capture runs with formatFrame (JPEG)
    fake.advanceBy(WORKING_CAPTURE_MS);
    coordinator.observe([target], { "turn-bot": first.frameHash! });
    await coordinator.tickAll();
    expect(target.capture).toHaveBeenCalledTimes(1);

    const third = coordinator.observe([target], { "turn-bot": first.frameHash! }).get("turn-bot")!;
    expect(third.unchanged).toBe(false);
    expect(third.fromTurn).toBe(false);
    expect(third.frameDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    coordinator.dispose();
  });
});
