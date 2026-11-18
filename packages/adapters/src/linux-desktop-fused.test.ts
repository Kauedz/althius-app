import type { AdapterContext, ComputerRef } from "@althius/adapter-kit";
import { createLogger, createTestSink, installLogger } from "@althius/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComputerScreenUnavailableError } from "./computer-screens.js";
import { LinuxDesktop, type LinuxDesktopHost } from "./linux-desktop.js";
import { type RemoteDesktop, RemoteDesktopSandboxProvider } from "./remote-desktop-sandbox.js";

const PNG_BASE64 = Buffer.from("fake-png-bytes").toString("base64");

function makeContext(overrides: Partial<AdapterContext> = {}): AdapterContext {
  return {
    operationId: "op-1",
    traceId: "trace-1",
    spaceId: "space-1",
    userId: "user-1",
    botId: "bot-1",
    screenLeaseId: "lease-1",
    signal: new AbortController().signal,
    ...overrides,
  };
}

const computer: ComputerRef = {
  id: "comp-1",
  botId: "bot-1",
  kind: "e2b",
  providerRef: "sb-1",
};

const env = {
  homeDir: "/home/user",
  workspaceDir: "/home/user/althius-home",
  browserProfilesDir: "/home/user/.browser-profiles",
  displayStart: 20,
  portStart: 6100,
  bindHost: "0.0.0.0",
};

describe("F3 fused LinuxDesktop actions (COMPUTER_FUSED_ACTIONS_ENABLED)", () => {
  const prevFused = process.env.COMPUTER_FUSED_ACTIONS_ENABLED;
  const prevTiming = process.env.COMPUTER_TIMING_ENABLED;

  afterEach(() => {
    if (prevFused === undefined) delete process.env.COMPUTER_FUSED_ACTIONS_ENABLED;
    else process.env.COMPUTER_FUSED_ACTIONS_ENABLED = prevFused;
    if (prevTiming === undefined) delete process.env.COMPUTER_TIMING_ENABLED;
    else process.env.COMPUTER_TIMING_ENABLED = prevTiming;
    installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
    vi.restoreAllMocks();
  });

  it("keeps N+2 roundtrips per act step and does not cache ensure when flag is off", async () => {
    delete process.env.COMPUTER_FUSED_ACTIONS_ENABLED;
    const commands: string[] = [];
    const host: LinuxDesktopHost = {
      environment: async () => env,
      run: async (_c, command) => {
        commands.push(command);
        if (command.includes("ALTHIUS_DESKTOP")) {
          return { code: 0, stdout: "ALTHIUS_DESKTOP=0:tok123\n" };
        }
        if (command.includes("xdotool getmouselocation")) {
          return { code: 0, stdout: `${PNG_BASE64}\nCURSOR X=10 Y=20\n` };
        }
        return { code: 0, stdout: "" };
      },
      screenUrl: async () => "https://example.invalid/vnc.html",
    };

    const desktop = new LinuxDesktop(host);
    const ctx = makeContext();
    await desktop.observe(computer, ctx); // ensure + observe = 2
    commands.length = 0;

    const result = await desktop.act(
      computer,
      {
        actions: [
          { kind: "pointer", type: "click", button: "left", x: 10, y: 20 },
          { kind: "key", key: "Return" },
          { kind: "wait", ms: 50 },
        ],
        settleMs: 100,
        observe: true,
      },
      ctx,
    );

    expect(result.completed).toBe(3);
    expect(result.observation?.image).toBeInstanceOf(Uint8Array);
    // 1 ensure + 3 actions + 1 settle + 1 observe = 6
    expect(commands).toHaveLength(6);
  });

  it("reduces act roundtrips to 1 with cached ensure when COMPUTER_FUSED_ACTIONS_ENABLED=true", async () => {
    process.env.COMPUTER_FUSED_ACTIONS_ENABLED = "true";
    process.env.COMPUTER_TIMING_ENABLED = "true";
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", sinks: [sink] }));

    const commands: string[] = [];
    const host: LinuxDesktopHost = {
      environment: async () => env,
      run: async (_c, command) => {
        commands.push(command);
        if (command.includes("ALTHIUS_DESKTOP")) {
          return { code: 0, stdout: "ALTHIUS_DESKTOP=0:tok123\n" };
        }
        if (command.includes("ALTHIUS_OBS_START")) {
          return {
            code: 0,
            stdout: [
              "ALTHIUS_COMPLETED=3",
              "ALTHIUS_OBS_START",
              `${PNG_BASE64}`,
              "CURSOR X=42 Y=84",
              "ALTHIUS_OBS_END",
            ].join("\n"),
          };
        }
        if (command.includes("xdotool getmouselocation")) {
          return { code: 0, stdout: `${PNG_BASE64}\nCURSOR X=10 Y=20\n` };
        }
        return { code: 0, stdout: "" };
      },
      screenUrl: async () => "https://example.invalid/vnc.html",
    };

    const desktop = new LinuxDesktop(host);
    const ctx = makeContext();
    await desktop.observe(computer, ctx); // cold ensure + observe = 2
    commands.length = 0;

    const first = await desktop.act(
      computer,
      {
        actions: [
          { kind: "pointer", type: "click", button: "left", x: 10, y: 20 },
          { kind: "clipboard", text: "secret-free hello" },
          { kind: "key", key: "Return" },
        ],
        settleMs: 200,
        observe: true,
      },
      ctx,
    );

    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain("ALTHIUS_COMPLETED");
    expect(commands[0]).toContain("ALTHIUS_OBS_START");
    expect(commands[0]).toContain("sleep 0.2");
    expect(first.completed).toBe(3);
    expect(first.observation?.cursor).toEqual({ x: 42, y: 84 });

    const actMetric = sink.events.find(
      (entry) => entry.message === "computer.step_ms" && entry.step === "act_total",
    );
    expect(actMetric?.["computer.roundtrips_per_step"]).toBe(1);
  });

  it("returns exact partial completed count when a mid-batch action fails in fused mode", async () => {
    process.env.COMPUTER_FUSED_ACTIONS_ENABLED = "true";
    const host: LinuxDesktopHost = {
      environment: async () => env,
      run: async (_c, command) => {
        if (command.includes("ALTHIUS_DESKTOP")) {
          return { code: 0, stdout: "ALTHIUS_DESKTOP=0:tok123\n" };
        }
        if (command.includes("ALTHIUS_OBS_START")) {
          return {
            code: 1,
            stdout: "ALTHIUS_COMPLETED=1\n",
            stderr: "xdotool failed on action 2",
          };
        }
        return { code: 0, stdout: `${PNG_BASE64}\nCURSOR X=10 Y=20\n` };
      },
      screenUrl: async () => "https://example.invalid/vnc.html",
    };

    const desktop = new LinuxDesktop(host);
    const ctx = makeContext();
    await desktop.observe(computer, ctx);

    const result = await desktop.act(
      computer,
      {
        actions: [
          { kind: "key", key: "a" },
          { kind: "key", key: "b" },
          { kind: "key", key: "c" },
        ],
        observe: true,
      },
      ctx,
    );

    expect(result).toEqual({ completed: 1 });
  });

  it("invalidates cached ensure on exit 75, lease change, and releaseScreen", async () => {
    process.env.COMPUTER_FUSED_ACTIONS_ENABLED = "true";
    let ensureCount = 0;
    let forceFence = false;
    const host: LinuxDesktopHost = {
      environment: async () => env,
      run: async (_c, command) => {
        if (command.includes("ALTHIUS_DESKTOP_RELEASED") || command.includes("desktop-control")) {
          return { code: 0, stdout: "ALTHIUS_DESKTOP_RELEASED=1\n" };
        }
        if (command.includes("ALTHIUS_DESKTOP")) {
          ensureCount += 1;
          return { code: 0, stdout: "ALTHIUS_DESKTOP=0:tok123\n" };
        }
        if (forceFence) {
          return { code: 75, stdout: "ALTHIUS_COMPLETED=0\n", stderr: "fenced" };
        }
        return {
          code: 0,
          stdout: `ALTHIUS_COMPLETED=1\nALTHIUS_OBS_START\n${PNG_BASE64}\nALTHIUS_OBS_END\n`,
        };
      },
      screenUrl: async () => "https://example.invalid/vnc.html",
    };

    const desktop = new LinuxDesktop(host);
    const ctx1 = makeContext({ screenLeaseId: "lease-1" });
    await desktop.observe(computer, ctx1);
    expect(ensureCount).toBe(1);

    // Same lease hits cache.
    await desktop.act(computer, { actions: [{ kind: "key", key: "a" }], observe: true }, ctx1);
    expect(ensureCount).toBe(1);

    // Changed lease misses cache.
    const ctx2 = makeContext({ screenLeaseId: "lease-2" });
    await desktop.act(computer, { actions: [{ kind: "key", key: "a" }], observe: true }, ctx2);
    expect(ensureCount).toBe(2);

    // Exit 75 throws ComputerScreenUnavailableError and evicts cache.
    forceFence = true;
    await expect(
      desktop.act(computer, { actions: [{ kind: "key", key: "a" }], observe: true }, ctx2),
    ).rejects.toBeInstanceOf(ComputerScreenUnavailableError);
    forceFence = false;
    await desktop.observe(computer, ctx2);
    expect(ensureCount).toBe(3);

    // releaseScreen evicts cache.
    await desktop.releaseScreen(computer, ctx2);
    await desktop.observe(computer, ctx2);
    expect(ensureCount).toBe(4);
  });

  it("propagates abort errors without wrapping them as partial success", async () => {
    process.env.COMPUTER_FUSED_ACTIONS_ENABLED = "true";
    const controller = new AbortController();
    const host: LinuxDesktopHost = {
      environment: async () => env,
      run: async (_c, command) => {
        if (command.includes("ALTHIUS_DESKTOP")) {
          return { code: 0, stdout: "ALTHIUS_DESKTOP=0:tok123\n" };
        }
        if (command.includes("ALTHIUS_COMPLETED")) {
          controller.abort();
          controller.signal.throwIfAborted();
        }
        return { code: 0, stdout: `${PNG_BASE64}\nCURSOR X=10 Y=20\n` };
      },
      screenUrl: async () => "https://example.invalid/vnc.html",
    };

    const desktop = new LinuxDesktop(host);
    const ctx = makeContext({ signal: controller.signal });
    await desktop.observe(computer, ctx);

    await expect(
      desktop.act(computer, { actions: [{ kind: "key", key: "a" }], observe: true }, ctx),
    ).rejects.toThrow();
  });

  it("invalidates desktop ensure cache when RemoteDesktopSandboxProvider stops a computer", async () => {
    process.env.COMPUTER_FUSED_ACTIONS_ENABLED = "true";
    let ensureCalls = 0;
    const remoteDesktop: RemoteDesktop = {
      sandboxId: "sb-stop",
      setTimeout: async () => {},
      getHost: () => "example.invalid",
      commands: {
        run: async (command) => {
          if (command.includes("ALTHIUS_DESKTOP")) {
            ensureCalls += 1;
            return { exitCode: 0, stdout: "ALTHIUS_DESKTOP=0:tok\n", stderr: "" };
          }
          return {
            exitCode: 0,
            stdout: `${PNG_BASE64}\nCURSOR X=1 Y=1\n`,
            stderr: "",
          };
        },
      },
      files: {
        makeDir: async () => true,
        list: async () => [],
        getInfo: async () => ({ name: "f", size: 0, mode: 0 }),
        read: async () => new Uint8Array(),
        write: async () => undefined,
      },
    };
    const provider = new RemoteDesktopSandboxProvider({
      id: "e2b",
      label: "E2B",
      apiKey: "test-key",
      template: "althius-computer",
      isTimeoutError: () => false,
      sdk: {
        create: async () => remoteDesktop,
        connect: async () => remoteDesktop,
        pause: async () => true,
        kill: async () => true,
      },
    });

    const ctx = makeContext();
    await provider.observe(computer, ctx);
    await provider.observe(computer, ctx);
    expect(ensureCalls).toBe(1);

    await provider.stop(computer, ctx);
    await provider.observe(computer, ctx);
    expect(ensureCalls).toBe(2);
  });
});
