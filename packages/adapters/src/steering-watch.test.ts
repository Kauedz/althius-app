import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchSteering } from "./steering-watch.js";

describe("watchSteering", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a waiting message once, and again only after it was taken and another came", async () => {
    let pending = false;
    const onPending = vi.fn();
    const watch = watchSteering({ hasPending: async () => pending, onPending, intervalMs: 100 });

    await vi.advanceTimersByTimeAsync(300);
    expect(onPending).not.toHaveBeenCalled();

    pending = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(onPending).toHaveBeenCalledTimes(1);

    pending = false;
    await vi.advanceTimersByTimeAsync(200);
    pending = true;
    await vi.advanceTimersByTimeAsync(200);
    expect(onPending).toHaveBeenCalledTimes(2);
    watch.stop();
  });

  it("does not start a read while the last one is still out", async () => {
    let release: (value: boolean) => void = () => undefined;
    const hasPending = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    const watch = watchSteering({ hasPending, onPending: vi.fn(), intervalMs: 100 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(hasPending).toHaveBeenCalledTimes(1);

    release(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(hasPending).toHaveBeenCalledTimes(2);
    watch.stop();
  });

  it("treats a failed read as not knowing, and keeps watching", async () => {
    let fail = true;
    const onPending = vi.fn();
    const watch = watchSteering({
      hasPending: async () => {
        if (fail) throw new Error("pool is busy");
        return true;
      },
      onPending,
      intervalMs: 100,
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(onPending).not.toHaveBeenCalled();

    fail = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(onPending).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it("stops reading once stopped", async () => {
    const hasPending = vi.fn(async () => false);
    const watch = watchSteering({ hasPending, onPending: vi.fn(), intervalMs: 100 });

    await vi.advanceTimersByTimeAsync(250);
    const calls = hasPending.mock.calls.length;
    watch.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(hasPending).toHaveBeenCalledTimes(calls);
  });
});
