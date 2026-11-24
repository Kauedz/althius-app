import type { AdapterContext, ComputerRef } from "@althius/adapter-kit";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildComputerSessionSummary,
  COMPUTER_LEASE_SCOPE,
  classifyComputerExecutionState,
  computerSessionScopeInstruction,
  describeComputerStateMessage,
} from "./computer-session-visibility.js";
import { FakeBrowserProvider } from "./fake-browser.js";
import {
  PREWARM_COOLDOWN_MS,
  reserveRunComputerPrewarm,
  resetPrewarmCooldownForTests,
  shouldPrewarmBotComputer,
} from "./run-computer.js";
import { pageBrowserTool } from "./run-tools-computer.js";

const context: AdapterContext = {
  operationId: "op-1",
  traceId: "trace-1",
  spaceId: "space-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

beforeEach(() => {
  resetPrewarmCooldownForTests();
});

describe("computer session visibility and honest lease boundaries", () => {
  it("classifies ready, busy, offline, booting, takeover, and error states with clear messages", () => {
    expect(classifyComputerExecutionState({ state: "running" })).toBe("ready");
    expect(classifyComputerExecutionState({ state: "running", busyBotName: "Bot A" })).toBe("busy");
    expect(classifyComputerExecutionState({ state: "stopped" })).toBe("offline");
    expect(classifyComputerExecutionState({ state: "suspended" })).toBe("offline");
    expect(classifyComputerExecutionState({ state: "booting" })).toBe("booting");
    expect(classifyComputerExecutionState({ state: "running", maintenanceId: "m1" })).toBe(
      "booting",
    );
    expect(classifyComputerExecutionState({ state: "running", controlHolder: "user" })).toBe(
      "takeover",
    );
    expect(classifyComputerExecutionState({ state: "running", heldForTakeover: true })).toBe(
      "takeover",
    );
    expect(classifyComputerExecutionState({ state: "quarantined" })).toBe("error");

    expect(
      describeComputerStateMessage({ executionState: "busy", busyBotName: "Importador" }),
    ).toContain("Importador");
    expect(describeComputerStateMessage({ executionState: "offline", kind: "desktop" })).toContain(
      "desktop app",
    );
    expect(describeComputerStateMessage({ executionState: "booting" })).toContain("booting");
    expect(describeComputerStateMessage({ executionState: "takeover" })).toContain("takeover");
    expect(describeComputerStateMessage({ executionState: "ready", mode: "dedicated" })).toContain(
      "single-execution lease",
    );
  });

  it("never pretends all user sessions are controlled in instructions or summaries", () => {
    const instruction = computerSessionScopeInstruction({
      computerId: "comp-99",
      mode: "dedicated",
      kind: "docker",
      state: "running",
      heldForTakeover: false,
    });
    expect(instruction).toContain("id=comp-99");
    expect(instruction).toContain(`scope=${COMPUTER_LEASE_SCOPE}`);
    expect(instruction).toContain("single-execution lease");
    expect(instruction).toContain("Never claim control over all of the user's open computers");

    const summary = buildComputerSessionSummary({
      computerId: "comp-99",
      botId: "bot-1",
      mode: "dedicated",
      kind: "docker",
      state: "running",
      leaseActive: true,
      session: { url: "https://example.test/empresas", title: "Empresas" },
    });
    expect(summary).toMatchObject({
      computerId: "comp-99",
      botId: "bot-1",
      executionState: "ready",
      leaseScope: "single_run_lease",
      leaseActive: true,
      session: { url: "https://example.test/empresas", title: "Empresas" },
    });
  });

  it("attaches computer, lease scope, execution state, and active tab context to browser tool results", async () => {
    const url = "https://example.test/crm";
    const computer: ComputerRef = { id: "c-1", botId: "b-1", kind: "fake", providerRef: "c-1" };
    const browser = new FakeBrowserProvider({
      pages: {
        [url]: {
          title: "CRM Empresas",
          html: "<!doctype html><html><head><title>CRM Empresas</title></head><body><h1>CRM</h1></body></html>",
        },
      },
    });
    const ctx = {
      deps: { prisma: { taughtSkill: { findFirst: async () => null } } },
      run: { spaceId: "space-1", botId: "b-1" },
      bot: { id: "b-1" },
      context,
      computer: {
        stored: {
          id: "comp-42",
          kind: "docker",
          state: "running",
          controlHolder: "bot",
          maintenanceId: null,
        },
        lease: { computerId: "comp-42", botId: "b-1", runId: "run-1", fence: 1 },
        lazy: { ready: computer },
        heldForTakeover: false,
        graphicalToolsAllowed: true,
        mode: "dedicated",
        checkpoint: { markDirty: () => {} },
        get: async () => computer,
      },
      tools: { disabled: new Set<string>() },
      providers: { browser },
      secrets: [],
      state: { screen: { unchangedVisualStreak: { count: 0 } } },
    };

    const nav = (await pageBrowserTool(
      ctx as never,
      { name: "browser_navigate", args: { url }, finish: async (r: unknown) => r } as never,
    )) as { computerSession?: Record<string, unknown> };

    expect(nav.computerSession).toMatchObject({
      computerId: "comp-42",
      mode: "dedicated",
      kind: "docker",
      executionState: "ready",
      leaseScope: "single_run_lease",
      leaseActive: true,
      session: { url, title: "CRM Empresas" },
    });
  });
});

describe("prewarm for attachments, JSON/browser tasks, and concurrency caps", () => {
  it("prewarms on JSON/CNPJ/browser/tab prompts and follow_up triggers, while respecting cooldown and cap", () => {
    const t0 = 2_000_000;
    expect(
      shouldPrewarmBotComputer({
        botId: "bot-json",
        trigger: "user",
        prompt: "Importar esses 4 JSONs com CNPJs",
        enabled: true,
        now: t0,
      }),
    ).toBe(true);

    expect(
      shouldPrewarmBotComputer({
        botId: "bot-followup",
        trigger: "follow_up",
        prompt: "Pode seguir",
        hasAttachments: true,
        enabled: true,
        now: t0,
      }),
    ).toBe(true);

    // reserveRunComputerPrewarm skips already-running or booting computers
    expect(
      reserveRunComputerPrewarm({
        botId: "bot-running",
        trigger: "user",
        prompt: "Abra a aba do navegador",
        computerState: "running",
        enabled: true,
        maxConcurrent: 2,
        now: t0,
      }),
    ).toBeNull();

    // Respects maxConcurrent cap (default 2)
    const release1 = reserveRunComputerPrewarm({
      botId: "bot-cap-1",
      trigger: "user",
      prompt: "Abra https://example.test no navegador",
      computerState: "stopped",
      enabled: true,
      maxConcurrent: 2,
      now: t0,
    });
    const release2 = reserveRunComputerPrewarm({
      botId: "bot-cap-2",
      trigger: "resume",
      prompt: "Continue com o anexo",
      hasAttachments: true,
      computerState: "suspended",
      enabled: true,
      maxConcurrent: 2,
      now: t0,
    });
    const blocked3 = reserveRunComputerPrewarm({
      botId: "bot-cap-3",
      trigger: "user",
      prompt: "Verifique a aba aberta",
      computerState: "stopped",
      enabled: true,
      maxConcurrent: 2,
      now: t0,
    });

    expect(release1).not.toBeNull();
    expect(release2).not.toBeNull();
    expect(blocked3).toBeNull();

    release1?.();
    const afterRelease = reserveRunComputerPrewarm({
      botId: "bot-cap-3",
      trigger: "user",
      prompt: "Verifique a aba aberta",
      computerState: "stopped",
      enabled: true,
      maxConcurrent: 2,
      now: t0 + PREWARM_COOLDOWN_MS,
    });
    expect(afterRelease).not.toBeNull();
    afterRelease?.();
    release2?.();
  });
});
