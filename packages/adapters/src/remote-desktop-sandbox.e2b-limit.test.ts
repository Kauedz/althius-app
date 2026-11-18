import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { E2BSandboxProvider, type E2BSandboxSdk } from "./e2b-sandbox.js";

const ONE_HOUR_MS = 3_600_000;
const FIFTY_SIX_MIN_MS = 56 * 60_000;

const ctx: AdapterContext = {
  operationId: "e2b-limit-test",
  traceId: "e2b-limit-test",
  spaceId: "space-a",
  userId: "user-1",
  botId: "bot-1",
  signal: new AbortController().signal,
};

function createFakeStatefulSdk(getNow: () => number) {
  let activeId = "sbx-1";
  let paused = false;
  let sessionStart = getNow();
  const files = new Map<string, string>();
  const pauseCalls: string[] = [];
  const connectCalls: string[] = [];

  const desktopHandle = () => ({
    sandboxId: activeId,
    setTimeout: vi.fn(async () => undefined),
    getHost: () => `${activeId}.e2b.example`,
    files: {
      makeDir: vi.fn(async () => undefined),
      write: vi.fn(async (entries: Array<{ path: string; data: ArrayBuffer }>) => {
        if (paused || getNow() - sessionStart >= ONE_HOUR_MS) {
          paused = true;
          throw Object.assign(new Error("Sandbox not running anymore"), {
            name: "SandboxNotFoundError",
          });
        }
        for (const entry of entries) {
          files.set(entry.path, Buffer.from(entry.data).toString("utf8"));
        }
      }),
      read: vi.fn(async (target: string) => Buffer.from(files.get(target) ?? "", "utf8")),
      list: vi.fn(async () => []),
    },
    commands: {
      run: vi.fn(async (cmd: string) => {
        if (paused || getNow() - sessionStart >= ONE_HOUR_MS) {
          paused = true;
          throw Object.assign(
            new Error("Sandbox was probably not running anymore due to timeout"),
            {
              name: "SandboxNotFoundError",
            },
          );
        }
        return { exitCode: 0, stdout: `ran:${cmd}`, stderr: "" };
      }),
    },
    screenshot: vi.fn(async () => new Uint8Array([1, 2, 3])),
  });

  const sdk: E2BSandboxSdk = {
    create: vi.fn(async () => {
      paused = false;
      sessionStart = getNow();
      return desktopHandle() as never;
    }),
    connect: vi.fn(async (id: string) => {
      connectCalls.push(id);
      paused = false;
      sessionStart = getNow();
      activeId = id;
      return desktopHandle() as never;
    }),
    pause: vi.fn(async (id: string) => {
      pauseCalls.push(id);
      paused = true;
      return true;
    }),
    kill: vi.fn(async () => true),
  };

  return {
    sdk,
    files,
    pauseCalls,
    connectCalls,
    expireNow: () => {
      paused = true;
    },
  };
}

describe("F13 E2B 1h session limit graceful pause/resume and timeout recovery", () => {
  it("gracefully pauses and resumes between commands before 1h without losing workspace files", async () => {
    let clock = 1_700_000_000_000;
    const fake = createFakeStatefulSdk(() => clock);
    const provider = new E2BSandboxProvider("fake-e2b-key", fake.sdk, {
      sessionLimitMs: ONE_HOUR_MS,
      now: () => clock,
    });

    const computer = await provider.provision({ botId: "bot-1", homePath: "/tmp/h1" }, ctx);
    await provider.writeFile(
      computer,
      { path: "notes.txt", content: Buffer.from("important-state") },
      ctx,
    );
    expect(fake.files.get("/home/user/althius-home/notes.txt")).toBe("important-state");

    // Advance past 55 min renewal threshold before the next command
    clock += FIFTY_SIX_MIN_MS;
    const events: unknown[] = [];
    for await (const ev of provider.execute(computer, { argv: ["echo", "hello"] }, ctx)) {
      events.push(ev);
    }

    expect(fake.pauseCalls).toEqual(["sbx-1"]);
    expect(fake.connectCalls).toEqual(["sbx-1"]);
    expect(events).toContainEqual({ type: "exit", code: 0 });
    // Files written before the pause/resume cycle remain intact via readFile
    expect(Buffer.from(await provider.readFile(computer, "notes.txt", ctx)).toString("utf8")).toBe(
      "important-state",
    );
  });

  it("resumes transparently when provider pauses after 1h mid-sequence without losing files", async () => {
    let clock = 1_700_000_000_000;
    const fake = createFakeStatefulSdk(() => clock);
    // Test without proactive renewal to prove hard-expiry recovery path also preserves files
    const provider = new E2BSandboxProvider("fake-e2b-key", fake.sdk, {
      now: () => clock,
    });

    const computer = await provider.provision({ botId: "bot-1", homePath: "/tmp/h1" }, ctx);
    await provider.writeFile(computer, { path: "draft.csv", content: Buffer.from("a,b,c") }, ctx);

    // Simulate E2B Hobby 1-hour expiry kicking in
    clock += ONE_HOUR_MS + 10_000;

    // Next command sees pause error -> recover() reconnects cleanly and asks to retry (no opaque crash)
    await expect(async () => {
      for await (const _ of provider.execute(computer, { argv: ["ls"] }, ctx)) {
        // iterate
      }
    }).rejects.toThrow(/resumed; try again/i);

    // Follow-up command succeeds cleanly against the resumed sandbox with files intact
    const events: unknown[] = [];
    for await (const ev of provider.execute(computer, { argv: ["cat", "draft.csv"] }, ctx)) {
      events.push(ev);
    }
    expect(events).toContainEqual({ type: "exit", code: 0 });
    expect(Buffer.from(await provider.readFile(computer, "draft.csv", ctx)).toString("utf8")).toBe(
      "a,b,c",
    );
  });
});
