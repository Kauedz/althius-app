import { afterEach, describe, expect, it, vi } from "vitest";

const published = vi.hoisted(() => [] as unknown[]);
vi.mock("./run-messages.js", () => ({
  publishMessage: vi.fn(async (_d: unknown, _r: unknown, _role: string, blocks: unknown) => {
    published.push(blocks);
  }),
}));

import {
  lookupDeadlineMs,
  noticeSlowRun,
  withLookupDeadline,
  withRecoveryHint,
} from "./tool-resilience.js";

afterEach(() => {
  published.length = 0;
  vi.useRealTimers();
});

describe("withRecoveryHint", () => {
  it("tells a failed lookup what to try next, in its own words when it has them", () => {
    const fetched = withRecoveryHint("web_fetch", { error: "boom" }) as { hint: string };
    expect(fetched.hint).toContain("web_search");
    expect(fetched.hint).toContain("never ask the person for a link");
    const other = withRecoveryHint("signal_collect", { error: "boom" }) as { hint: string };
    expect(other.hint).toContain("Never ask the person for something you can look up yourself");
  });

  it("leaves a success, a refusal, a hint already there and any tool that acts alone", () => {
    expect(withRecoveryHint("web_fetch", { url: "x" })).toEqual({ url: "x" });
    expect(withRecoveryHint("web_fetch", "text")).toBe("text");
    const refused = { error: "This tool is disabled for this bot." };
    expect(withRecoveryHint("web_fetch", refused)).toBe(refused);
    const hinted = { error: "x", hint: "mine" };
    expect(withRecoveryHint("web_fetch", hinted)).toBe(hinted);
    // A stopped run and a badly formed call are not failures to work around.
    const stopped = { error: "cancelled" };
    expect(withRecoveryHint("web_fetch", { error: "boom" }, true)).toEqual({ error: "boom" });
    expect(withRecoveryHint("web_fetch", stopped)).toBe(stopped);
    const invalid = { error: "url must be an http(s) URL" };
    expect(withRecoveryHint("web_fetch", invalid)).toBe(invalid);
    const sends = { error: "failed" };
    expect(withRecoveryHint("probe_send", sends)).toBe(sends);
  });
});

describe("withLookupDeadline", () => {
  it("stops waiting for a lookup that hangs and says what to do instead", async () => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => undefined);
    const pending = withLookupDeadline("web_fetch", new AbortController().signal, () => never);
    await vi.advanceTimersByTimeAsync(lookupDeadlineMs("web_fetch")! + 1);
    const result = (await pending) as { error: string; hint: string };
    expect(result.error).toContain("web_fetch took longer than 45 seconds");
    expect(result.hint).toContain("web_search");
  });

  it("returns what a quick lookup answered, and never times out a tool with no deadline", async () => {
    const quick = await withLookupDeadline(
      "web_fetch",
      new AbortController().signal,
      async () => "ok",
    );
    expect(quick).toBe("ok");
    vi.useFakeTimers();
    let done = false;
    const slow = withLookupDeadline("probe_send", new AbortController().signal, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10 * 60_000));
      done = true;
      return "sent";
    });
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
    expect(await slow).toBe("sent");
    expect(done).toBe(true);
  });

  it("lets the run's own stop win", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      withLookupDeadline("web_fetch", controller.signal, async () => "late"),
    ).rejects.toBeDefined();
  });
});

describe("noticeSlowRun", () => {
  const ctx = () => ({ state: {}, deps: {}, run: {} }) as never;

  it("stays quiet at first, then says the run is still going after four minutes, and again every eight", async () => {
    const run = ctx();
    const start = 1_000_000;
    await noticeSlowRun(run, start);
    await noticeSlowRun(run, start + 3 * 60_000);
    expect(published).toHaveLength(0);
    await noticeSlowRun(run, start + 4 * 60_000);
    expect(published).toHaveLength(1);
    expect(JSON.stringify(published[0])).toContain("Ainda estou trabalhando nisso (4 min)");
    await noticeSlowRun(run, start + 8 * 60_000);
    expect(published).toHaveLength(1);
    await noticeSlowRun(run, start + 12 * 60_000);
    expect(published).toHaveLength(2);
  });

  it("keeps each run's own pace", async () => {
    const a = ctx();
    const b = ctx();
    await noticeSlowRun(a, 0);
    await noticeSlowRun(b, 5 * 60_000);
    await noticeSlowRun(a, 5 * 60_000);
    expect(published).toHaveLength(1);
  });
});
