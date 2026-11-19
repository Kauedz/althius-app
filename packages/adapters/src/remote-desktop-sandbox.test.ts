import type { AdapterContext, ComputerRef } from "@althius/adapter-kit";
import { SandboxNotFoundError } from "@e2b/desktop";
import { describe, expect, it, vi } from "vitest";
import { E2BSandboxProvider } from "./e2b-sandbox.js";
import { desktopCommandResponder } from "./linux-desktop.test-support.js";
import type { RemoteDesktop, RemoteDesktopSdk } from "./remote-desktop-sandbox.js";
import { RemoteDesktopSandboxProvider } from "./remote-desktop-sandbox.js";
import { isSandboxGoneError } from "./sandbox-errors.js";

const context: AdapterContext & { botId: string } = {
  operationId: "op-screen-test",
  traceId: "trace-screen-test",
  spaceId: "space-1",
  userId: "user-1",
  botId: "bot-1",
  signal: new AbortController().signal,
};

const computer: ComputerRef = {
  id: "comp-1",
  providerRef: "sbx-e2b-1",
  kind: "e2b",
  botId: "bot-1",
};

function createFakeDesktop(options?: {
  sandboxId?: string;
  trafficAccessToken?: string;
  onSetTimeout?: () => Promise<void>;
  onCommandRun?: (
    command: string,
  ) => { exitCode: number; stdout: string; stderr: string } | undefined;
}): RemoteDesktop {
  const files = new Map<string, Uint8Array>();
  const respond = desktopCommandResponder();
  return {
    sandboxId: options?.sandboxId ?? "sbx-e2b-1",
    ...(options && "trafficAccessToken" in options
      ? { trafficAccessToken: options.trafficAccessToken }
      : {}),
    setTimeout: vi.fn(async () => {
      await options?.onSetTimeout?.();
    }),
    getHost: (port: number) => `${port}-${options?.sandboxId ?? "sbx-e2b-1"}.e2b.app`,
    commands: {
      run: vi.fn(async (command: string) => {
        const override = options?.onCommandRun?.(command);
        if (override) return override;
        return respond(command) ?? { stdout: "", stderr: "", exitCode: 0 };
      }),
    },
    files: {
      makeDir: vi.fn(async () => true),
      list: vi.fn(async () => []),
      getInfo: vi.fn(async () => ({ name: "stub", size: 0, mode: 0o644 })),
      read: vi.fn(async (filePath: string) => {
        const data = files.get(filePath);
        if (!data) throw new Error(`Missing file: ${filePath}`);
        return data;
      }),
      write: vi.fn(async (entries) => {
        const list = Array.isArray(entries) ? entries : [entries];
        for (const entry of list) {
          files.set(entry.path, new Uint8Array(entry.data));
        }
        return {};
      }),
    },
  };
}

function createStubSdk(overrides: Partial<RemoteDesktopSdk>): RemoteDesktopSdk {
  return {
    create: vi.fn(async () => createFakeDesktop()),
    connect: vi.fn(async () => createFakeDesktop()),
    pause: vi.fn(async () => undefined),
    kill: vi.fn(async () => true),
    ...overrides,
  };
}

describe("RemoteDesktopSandboxProvider screen and terminal connections", () => {
  it("includes e2b-traffic-access-token headers when the sandbox exposes a token", async () => {
    const token = "fake-traffic-token-screen";
    const connect = vi.fn(async () => createFakeDesktop({ trafficAccessToken: token }));
    const provider = new E2BSandboxProvider("fake-api-key", createStubSdk({ connect }));

    const screen = await provider.connectScreen(computer, { view: "stream" }, context);
    expect(screen.url).toContain("https://6100-sbx-e2b-1.e2b.app/vnc.html");
    expect(screen.url).not.toContain(token);
    expect(screen.headers).toEqual({ "e2b-traffic-access-token": token });

    const terminal = await provider.connectTerminal(computer, { controlToken: "lease-1" }, context);
    expect(terminal.url).toContain("https://");
    expect(terminal.url).not.toContain(token);
    expect(terminal.headers).toEqual({ "e2b-traffic-access-token": token });
  });

  it("omits screen headers when no trafficAccessToken is exposed or on non-E2B providers", async () => {
    for (const trafficAccessToken of [undefined, "", "   "]) {
      const connect = vi.fn(async () => createFakeDesktop({ trafficAccessToken }));
      const provider = new E2BSandboxProvider("fake-api-key", createStubSdk({ connect }));

      const screen = await provider.connectScreen(computer, { view: "stream" }, context);
      const terminal = await provider.connectTerminal(
        computer,
        { controlToken: "lease-1" },
        context,
      );
      expect(screen.headers).toBeUndefined();
      expect(terminal.headers).toBeUndefined();
    }

    const nonE2BProvider = new RemoteDesktopSandboxProvider({
      id: "novita",
      label: "Novita",
      apiKey: "fake-novita-key",
      template: "althius-desktop",
      sdk: createStubSdk({
        connect: vi.fn(async () => createFakeDesktop({ trafficAccessToken: "ignored-token" })),
      }),
      isTimeoutError: () => false,
    });
    const screen = await nonE2BProvider.connectScreen(computer, { view: "stream" }, context);
    expect(screen.headers).toBeUndefined();
  });

  it("resumes a paused cached sandbox via connect before generating screen or terminal URLs", async () => {
    let paused = false;
    let connectCount = 0;
    const connect = vi.fn(async () => {
      connectCount += 1;
      paused = false;
      const token = `resumed-token-${connectCount}`;
      return createFakeDesktop({
        trafficAccessToken: token,
        onSetTimeout: async () => {
          if (paused) throw new SandboxNotFoundError("404: sandbox is paused");
        },
      });
    });

    const provider = new E2BSandboxProvider("fake-api-key", createStubSdk({ connect }));

    const first = await provider.connectScreen(computer, { view: "stream" }, context);
    expect(first.headers).toEqual({ "e2b-traffic-access-token": "resumed-token-1" });
    expect(connect).toHaveBeenCalledTimes(1);

    // Pause happens within the box cache window; connectScreen must verify/resume before returning URL.
    paused = true;
    const resumedScreen = await provider.connectScreen(computer, { view: "stream" }, context);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(resumedScreen.headers).toEqual({ "e2b-traffic-access-token": "resumed-token-2" });

    paused = true;
    const resumedTerminal = await provider.connectTerminal(
      computer,
      { controlToken: "lease-1" },
      context,
    );
    expect(connect).toHaveBeenCalledTimes(3);
    expect(resumedTerminal.headers).toEqual({ "e2b-traffic-access-token": "resumed-token-3" });
  });

  it("retries transparently when recover resumes a paused sandbox lacking setTimeout", async () => {
    let failedOnce = false;
    let connectCount = 0;
    const connect = vi.fn(async () => {
      connectCount += 1;
      const desktop = createFakeDesktop({
        trafficAccessToken: `recovered-token-${connectCount}`,
        onCommandRun: () => {
          if (!failedOnce) {
            failedOnce = true;
            throw Object.assign(new Error("409: Sandbox is paused"), { status: 409 });
          }
        },
      });
      // Strip setTimeout to force detection inside desktop command execution + recover().
      return { ...desktop, setTimeout: undefined } as unknown as RemoteDesktop;
    });

    const provider = new E2BSandboxProvider("fake-api-key", createStubSdk({ connect }));
    const screen = await provider.connectScreen(computer, { view: "stream" }, context);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(screen.headers).toEqual({ "e2b-traffic-access-token": "recovered-token-2" });
  });

  it("maps missing E2B sandboxes to sandboxGoneError on connectScreen and connectTerminal", async () => {
    const errors: unknown[] = [
      new SandboxNotFoundError("Sandbox sbx-e2b-1 not found"),
      Object.assign(new Error("404: sandbox not found"), { status: 404 }),
      Object.assign(new Error("502: sandbox not found"), { status: 502 }),
    ];

    for (const sdkError of errors) {
      const provider = new E2BSandboxProvider(
        "fake-api-key",
        createStubSdk({
          connect: vi.fn(async () => {
            throw sdkError;
          }),
        }),
      );

      await provider.connectScreen(computer, { view: "stream" }, context).then(
        () => expect.unreachable("expected connectScreen to fail"),
        (error) => expect(isSandboxGoneError(error)).toBe(true),
      );
      await provider.connectTerminal(computer, { controlToken: "lease-1" }, context).then(
        () => expect.unreachable("expected connectTerminal to fail"),
        (error) => expect(isSandboxGoneError(error)).toBe(true),
      );
    }
  });
});
