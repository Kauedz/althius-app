import type { Actor } from "@althius/contracts";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouterContext } from "./context.js";
import { funnelTriggersRoutes } from "./funnel-triggers.js";
import { routinesRoutes } from "./routines.js";

const actorA: Actor = {
  userId: "user-1",
  spaceId: "space-a",
  email: "ada@example.com",
  isDeploymentOwner: false,
};

function baseEnv() {
  return {
    automationsPageEnabled: true,
    agentRuntime: "scripted",
    defaultProvider: "openai",
    defaultModel: "gpt-4o",
    webOrigin: "http://localhost:5173",
    screenProxySecret: "secret",
    sandboxProvider: "fake",
  };
}

describe("funnelTriggers routes & routine funnelTrigger support", () => {
  it("reads, updates, and kill-switches per-space funnel trigger config with safe suggest defaults", async () => {
    let savedConfig: {
      enabled: boolean;
      autopilotSendEnabled: boolean;
      prospectReplyMode: string;
      prospectReplyEvents: string[];
      autopilotKillSwitch: boolean;
      autopilotKillSwitchAt: Date | null;
    } | null = null;
    const ctx = createRouterContext({
      prisma: {
        funnelSpaceConfig: {
          findUnique: vi.fn(async () => savedConfig),
          upsert: vi.fn(
            async ({
              create,
              update,
            }: {
              create: typeof savedConfig;
              update: Partial<NonNullable<typeof savedConfig>>;
            }) => {
              savedConfig = savedConfig
                ? {
                    ...savedConfig,
                    ...Object.fromEntries(
                      Object.entries(update).filter(([, value]) => value !== undefined),
                    ),
                  }
                : {
                    ...create!,
                    autopilotKillSwitchAt: create?.autopilotKillSwitchAt ?? null,
                  };
              return savedConfig;
            },
          ),
        },
      } as never,
      accountEvents: { notify: vi.fn(async () => undefined) } as never,
      env: baseEnv(),
    } as never);

    const routes = funnelTriggersRoutes(ctx);
    const initial = await call(routes.funnelTriggers.config, undefined, {
      context: { actor: actorA } as never,
    });
    expect(initial).toMatchObject({
      enabled: true,
      autopilotSendEnabled: false,
      prospectReplyMode: "suggest",
      autopilotKillSwitch: false,
    });

    const autopilotOn = await call(
      routes.funnelTriggers.updateConfig,
      { prospectReplyMode: "autopilot" },
      { context: { actor: actorA } as never },
    );
    expect(autopilotOn).toMatchObject({
      enabled: true,
      autopilotSendEnabled: true,
      prospectReplyMode: "autopilot",
      autopilotKillSwitch: false,
    });

    const killed = await call(routes.funnelTriggers.killAutopilot, undefined, {
      context: { actor: actorA } as never,
    });
    expect(killed).toMatchObject({
      enabled: true,
      autopilotSendEnabled: false,
      autopilotKillSwitch: true,
    });
    expect(killed.autopilotKillSwitchAt).toBeTruthy();

    const updated = await call(
      routes.funnelTriggers.updateConfig,
      { enabled: false },
      { context: { actor: actorA } as never },
    );
    expect(updated).toMatchObject({ enabled: false, autopilotSendEnabled: false });
  });

  it("lists funnel trigger runs and pending account suggestions scoped to the actor space", async () => {
    const now = new Date("2026-11-22T15:00:00.000Z");
    const ctx = createRouterContext({
      prisma: {
        funnelTriggerRun: {
          findMany: vi.fn(async () => [
            {
              id: "tr-1",
              routineId: "rt-1",
              eventId: "ev-1",
              accountId: "acc-1",
              eventType: "signal_added",
              playbookId: "signal_touch_draft",
              status: "awaiting_approval",
              generatedApproval: true,
              usedModel: false,
              approvalKind: "chat",
              sequenceId: null,
              runId: "run-1",
              messageId: "msg-1",
              summary: "Toque sobre sinal para Acme",
              reason: null,
              createdAt: now,
              routine: { name: "Toque por sinal", botId: "bot-1", bot: { name: "BDR" } },
              account: { name: "Acme", domain: "acme.com.br" },
            },
          ]),
        },
        targetSequence: {
          findMany: vi.fn(async () => [
            {
              id: "seq-1",
              name: "Cadência Acme",
              createdAt: now,
              createdByBot: { name: "BDR" },
              _count: { steps: 3 },
            },
          ]),
        },
        run: {
          findMany: vi.fn(async () => [{ id: "run-1", status: "waiting_input" }]),
        },
        message: {
          findMany: vi.fn(async () => [
            {
              id: "msg-1",
              runId: "run-1",
              createdAt: now,
              blocks: [
                { kind: "text", text: "Rascunho pronto" },
                { kind: "ask", approvalEffectId: "eff-1", status: "pending", text: "Review" },
              ],
            },
          ]),
        },
      } as never,
      env: baseEnv(),
    } as never);

    const routes = funnelTriggersRoutes(ctx);
    const runs = await call(
      routes.funnelTriggers.runs,
      { limit: 10 },
      { context: { actor: actorA } as never },
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      id: "tr-1",
      eventType: "signal_added",
      status: "awaiting_approval",
      generatedApproval: true,
      accountName: "Acme",
      routineName: "Toque por sinal",
    });

    const suggestions = await call(
      routes.funnelTriggers.accountSuggestions,
      { accountId: "acc-1" },
      { context: { actor: actorA } as never },
    );
    expect(suggestions.length).toBeGreaterThanOrEqual(1);
    expect(suggestions.some((s) => s.kind === "sequence" && s.sequenceId === "seq-1")).toBe(true);
  });

  it("rewrites a funnel trigger prompt safely with fallback when no client model is connected", async () => {
    const ctx = createRouterContext({
      prisma: {} as never,
      secrets: { load: vi.fn(async () => "") } as never,
      env: baseEnv(),
    } as never);

    const routes = funnelTriggersRoutes(ctx);
    const rewritten = await call(
      routes.funnelTriggers.rewritePrompt,
      {
        description: "Quando entrar em abordagem, prepare uma cadência curta citando sinais.",
        event: "account_stage_changed",
        playbookId: "propose_sequence_on_stage",
      },
      { context: { actor: actorA } as never },
    );
    expect(rewritten.usedModel).toBe(false);
    expect(rewritten.prompt).toContain("aprovação humana");
  });

  it("creates and updates a routine with funnelTrigger while keeping nextRunAt null and rejecting cron mixing", async () => {
    const now = new Date("2026-11-22T15:00:00.000Z");
    const savedRows: Array<Record<string, unknown>> = [];
    const bot = {
      id: "bot-1",
      spaceId: "space-a",
      userId: "user-1",
      name: "BDR",
      color: "blue",
      archivedAt: null,
      computer: null,
      thread: { id: "thread-1" },
    };

    const ctx = createRouterContext({
      prisma: {
        bot: {
          findFirst: vi.fn(async () => bot),
        },
        routine: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            const row = {
              id: "rt-funnel-1",
              watch: null,
              watchState: null,
              funnelTrigger: null,
              lastRunAt: null,
              createdAt: now,
              ...data,
            };
            savedRows.push(row);
            return row;
          }),
          findFirst: vi.fn(async () => savedRows[0] ?? null),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            const definedPatch = Object.fromEntries(
              Object.entries(data).filter(([, value]) => value !== undefined),
            );
            const updated = { ...savedRows[0], ...definedPatch };
            savedRows[0] = updated;
            return updated;
          }),
        },
      } as never,
      events: { append: vi.fn(async () => ({ seq: 1 })) } as never,
      jobs: {
        enqueue: vi.fn(async () => undefined),
        cancel: vi.fn(async () => undefined),
      } as never,
      env: baseEnv(),
    } as never);

    const routes = routinesRoutes(ctx);
    const created = await call(
      routes.routines.create,
      {
        botId: "bot-1",
        name: "Propor sequência ao entrar em Abordagem",
        prompt: "Prepare uma sequência personalizada para aprovação humana.",
        crons: [],
        timezone: "America/Sao_Paulo",
        active: true,
        notify: true,
        webhookEnabled: false,
        githubEnabled: false,
        messageProvider: null,
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        funnelTrigger: {
          event: "account_stage_changed",
          playbookId: "propose_sequence_on_stage",
          action: "propose_sequence",
          filters: { stages: ["reaching_out"], requireNoLiveSequence: true },
        },
      },
      { context: { actor: actorA } as never },
    );

    expect(created.nextRunAt).toBeNull();
    expect(created.funnelTrigger?.event).toBe("account_stage_changed");
    expect(created.funnelTrigger?.playbookId).toBe("propose_sequence_on_stage");

    // Reject adding a cron schedule onto an existing funnel trigger routine.
    await expect(
      call(
        routes.routines.update,
        { routineId: "rt-funnel-1", crons: ["0 9 * * 1-5"] },
        { context: { actor: actorA } as never },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Toggling active off and updating filters succeeds cleanly.
    const toggled = await call(
      routes.routines.update,
      {
        routineId: "rt-funnel-1",
        active: false,
        funnelTrigger: {
          event: "account_stage_changed",
          playbookId: "propose_sequence_on_stage",
          action: "propose_sequence",
          filters: { stages: ["reaching_out", "hot"], requireNoLiveSequence: true },
        },
      },
      { context: { actor: actorA } as never },
    );
    expect(toggled.active).toBe(false);
    expect(toggled.funnelTrigger?.filters.stages).toEqual(["reaching_out", "hot"]);
  });
});
