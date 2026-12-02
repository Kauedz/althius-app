import type { AgentRuntime } from "@althius/adapter-kit";
import type { WorkflowGraph } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import {
  createAutomationHandlers,
  dispatchTriggerWorkflows,
  reconcileScheduledAutomationWorkflows,
  resumeAutomationApprovalRun,
} from "./automation-runtime.js";
import type { MatrixClient } from "./matrix/client.js";
import { executeWorkflowRun } from "./workflow-runner.js";

type StoredWorkflow = {
  id: string;
  spaceId: string;
  name: string;
  description: string | null;
  folder: string | null;
  defaultBotId: string | null;
  active: boolean;
  graph: WorkflowGraph;
  version: number;
  crons: string[];
  timezone: string;
  nextRunAt: Date | null;
  triggerKinds: string[];
  webhookSecretHash: string | null;
  createdByUserId: string | null;
  lastRunAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type StoredRun = {
  id: string;
  spaceId: string;
  workflowId: string;
  triggerNodeId: string | null;
  triggerType: string;
  triggerPayload?: unknown;
  startedFromNodeId: string | null;
  status: string;
  approvalId: string | null;
  totalCostMicros: number;
  error: string | null;
  leaseOwner: string | null;
  leaseUntil: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
};

type StoredStep = {
  id: string;
  spaceId: string;
  runId: string;
  nodeId: string;
  nodeKind: string;
  status: string;
  input: unknown;
  output: unknown;
  artifacts: unknown;
  branchTaken: string | null;
  durationMs: number | null;
  costMicros: number;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
};

function makeInMemoryPrisma(initialWorkflows: StoredWorkflow[] = []) {
  const workflows = new Map<string, StoredWorkflow>(initialWorkflows.map((w) => [w.id, { ...w }]));
  const runs = new Map<string, StoredRun>();
  const steps = new Map<string, StoredStep>();
  let runSeq = 0;
  let stepSeq = 0;

  const prisma = {
    bot: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) => ({
        id: where.id,
        name: "Bia SDR",
        userId: "user-1",
        instructions: "Responda com clareza em português.",
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
      })),
    },
    spaceMember: {
      findMany: vi.fn(async () => [{ userId: "user-1", role: "owner" }]),
    },
    automationWorkflow: {
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: {
            spaceId?: string;
            active?: boolean;
            triggerKinds?: { has: string };
            nextRunAt?: { lte: Date };
          };
        }) => {
          return [...workflows.values()].filter((w) => {
            if (where.spaceId && w.spaceId !== where.spaceId) return false;
            if (where.active !== undefined && w.active !== where.active) return false;
            if (where.triggerKinds?.has && !w.triggerKinds.includes(where.triggerKinds.has)) {
              return false;
            }
            if (where.nextRunAt?.lte) {
              if (!w.nextRunAt || w.nextRunAt.getTime() > where.nextRunAt.lte.getTime()) {
                return false;
              }
            }
            return true;
          });
        },
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) => {
        const w = workflows.get(where.id);
        return w && w.spaceId === where.spaceId ? w : null;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; spaceId: string; active?: boolean; nextRunAt?: Date };
          data: Partial<StoredWorkflow>;
        }) => {
          const w = workflows.get(where.id);
          if (!w || w.spaceId !== where.spaceId) return { count: 0 };
          if (where.active !== undefined && w.active !== where.active) return { count: 0 };
          if (
            where.nextRunAt &&
            (!w.nextRunAt || w.nextRunAt.getTime() !== where.nextRunAt.getTime())
          ) {
            return { count: 0 };
          }
          Object.assign(w, data);
          return { count: 1 };
        },
      ),
    },
    automationRun: {
      create: vi.fn(async ({ data }: { data: Partial<StoredRun> }) => {
        runSeq += 1;
        const row: StoredRun = {
          id: `run-${runSeq}`,
          spaceId: data.spaceId!,
          workflowId: data.workflowId!,
          triggerNodeId: data.triggerNodeId ?? null,
          triggerType: data.triggerType ?? "manual",
          triggerPayload: data.triggerPayload,
          startedFromNodeId: data.startedFromNodeId ?? null,
          status: data.status ?? "queued",
          approvalId: null,
          totalCostMicros: 0,
          error: null,
          leaseOwner: data.leaseOwner ?? null,
          leaseUntil: data.leaseUntil ?? null,
          startedAt: null,
          finishedAt: null,
          createdAt: new Date("2026-12-02T12:00:00Z"),
        };
        runs.set(row.id, row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) => {
        const row = runs.get(where.id);
        if (!row || row.spaceId !== where.spaceId) return null;
        return {
          ...row,
          steps: [...steps.values()].filter((s) => s.runId === row.id),
        };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; spaceId: string; status?: string };
          data: Partial<StoredRun>;
        }) => {
          const row = runs.get(where.id);
          if (!row || row.spaceId !== where.spaceId) return { count: 0 };
          if (where.status && row.status !== where.status) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      ),
    },
    automationStepRun: {
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { runId_nodeId: { runId: string; nodeId: string } };
          create: Partial<StoredStep>;
          update: Partial<StoredStep>;
        }) => {
          const key = `${where.runId_nodeId.runId}:${where.runId_nodeId.nodeId}`;
          const existing = steps.get(key);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          stepSeq += 1;
          const row: StoredStep = {
            id: `step-${stepSeq}`,
            spaceId: create.spaceId!,
            runId: create.runId!,
            nodeId: create.nodeId!,
            nodeKind: create.nodeKind!,
            status: create.status!,
            input: create.input ?? null,
            output: create.output ?? null,
            artifacts: create.artifacts ?? [],
            branchTaken: create.branchTaken ?? null,
            durationMs: create.durationMs ?? null,
            costMicros: create.costMicros ?? 0,
            error: create.error ?? null,
            startedAt: create.startedAt ?? null,
            finishedAt: create.finishedAt ?? null,
            createdAt: new Date("2026-12-02T12:00:00Z"),
          };
          steps.set(key, row);
          return row;
        },
      ),
    },
  } as unknown as PrismaClient;

  return { prisma, workflows, runs, steps };
}

function makeFakeRuntime(replyFactory: (prompt: string) => string): AgentRuntime {
  return {
    describe: () => ({ id: "fake", contractVersion: "1", adapterVersion: "1", capabilities: {} }),
    async *run(input: { prompt: string }) {
      const answer = replyFactory(input.prompt);
      yield { type: "text", text: answer };
      yield { type: "done", text: answer };
    },
  } as unknown as AgentRuntime;
}

describe("automation-runtime (Onda 6 production executors)", () => {
  it("runs the full WhatsApp Voice AI pipeline: m.audio -> STT -> Bot -> TTS -> native m.audio voice note", async () => {
    const graph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "trig", kind: "trigger", x: 0, y: 0, config: { triggerKind: "whatsapp" } },
        { id: "stt", kind: "voice", x: 200, y: 0, config: { operation: "stt" } },
        {
          id: "bot",
          kind: "agent",
          x: 400,
          y: 0,
          config: { botId: "bot-1", task: "Responda ao cliente: {{stt.text}}" },
        },
        {
          id: "tts",
          kind: "voice",
          x: 600,
          y: 0,
          config: { operation: "tts", text: "{{bot.text}}", voiceId: "pt-br-1" },
        },
        {
          id: "out",
          kind: "output",
          x: 800,
          y: 0,
          config: { target: "whatsapp_audio", message: "{{bot.text}}" },
        },
      ],
      edges: [
        { id: "e1", from: "trig", to: "stt", portType: "audio" },
        { id: "e2", from: "stt", to: "bot", portType: "text" },
        { id: "e3", from: "bot", to: "tts", portType: "text" },
        { id: "e4", from: "tts", to: "out", portType: "audio" },
      ],
    };

    const now = new Date("2026-12-02T12:00:00Z");
    const { prisma } = makeInMemoryPrisma([
      {
        id: "wf-voice",
        spaceId: "space-1",
        name: "Atendimento WhatsApp Voz",
        description: null,
        folder: null,
        defaultBotId: "bot-1",
        active: true,
        graph,
        version: 1,
        crons: [],
        timezone: "America/Sao_Paulo",
        nextRunAt: null,
        triggerKinds: ["whatsapp"],
        webhookSecretHash: null,
        createdByUserId: "user-1",
        lastRunAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const downloadMedia = vi.fn(async () => ({
      bytes: new Uint8Array([9, 8, 7]),
      contentType: "audio/ogg",
    }));
    const uploadMedia = vi.fn(async () => "mxc://hs.example/reply-voice");
    const sendAudio = vi.fn(async () => undefined);
    const matrix = { downloadMedia, uploadMedia, sendAudio } as unknown as MatrixClient;

    const transcribe = vi.fn(async () => ({ text: "Qual o prazo de entrega?" }));
    const synthesize = vi.fn(async () => ({
      bytes: new Uint8Array([1, 2, 3, 4, 5]),
      mimeType: "audio/ogg",
      durationMs: 2800,
    }));

    const results = await dispatchTriggerWorkflows(
      {
        prisma,
        runtime: makeFakeRuntime((prompt) =>
          prompt.includes("prazo de entrega") ? "Nosso prazo padrão é de 5 dias úteis!" : "Ok",
        ),
        matrix,
        resolveModel: async () => ({
          id: "gpt-4o-mini",
          provider: "openai",
          modelId: "gpt-4o-mini",
          apiKey: "fake",
        }),
        voiceOverride: { transcribe, synthesize },
        now: () => now,
      },
      {
        spaceId: "space-1",
        triggerKind: "whatsapp",
        payload: {
          roomId: "!wa-room:hs.example",
          userId: "user-1",
          sender: "@whatsapp_5511999990000:hs.example",
          audio: { url: "mxc://hs.example/inbound-1", mimeType: "audio/ogg", durationMs: 4000 },
        },
      },
    );

    expect(results).toEqual([{ workflowId: "wf-voice", runId: "run-1", status: "completed" }]);
    expect(downloadMedia).toHaveBeenCalledWith("mxc://hs.example/inbound-1", expect.any(Number));
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(synthesize).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Nosso prazo padrão é de 5 dias úteis!",
        voiceId: "pt-br-1",
      }),
    );
    expect(uploadMedia).toHaveBeenCalledWith(
      "user-1",
      expect.any(Uint8Array),
      "audio/ogg",
      "voice.ogg",
    );
    expect(sendAudio).toHaveBeenCalledWith(
      "user-1",
      "!wa-room:hs.example",
      expect.objectContaining({
        mxcUrl: "mxc://hs.example/reply-voice",
        mimeType: "audio/ogg",
        sizeBytes: 5,
        durationMs: 2800,
      }),
      expect.any(String),
    );
  });

  it("evaluates natural-language LLM conditions and pauses/resumes approval runs atomically", async () => {
    const graph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "t1", kind: "trigger", x: 0, y: 0, config: { triggerKind: "signal" } },
        {
          id: "c1",
          kind: "condition",
          x: 200,
          y: 0,
          config: { mode: "llm", rule: "O sinal indica expansão comercial?" },
        },
        {
          id: "a1",
          kind: "approval",
          x: 400,
          y: 0,
          config: { question: "Aprovar contato sobre: {{t1.text}}" },
        },
        {
          id: "o1",
          kind: "output",
          x: 600,
          y: 0,
          config: { target: "whatsapp", message: "Oi! Vi o sinal: {{t1.text}}" },
        },
      ],
      edges: [
        { id: "e1", from: "t1", to: "c1", portType: "text" },
        { id: "e2", from: "c1", to: "a1", portType: "text", branch: "yes" },
        { id: "e3", from: "a1", to: "o1", portType: "text", branch: "approved" },
      ],
    };

    const now = new Date("2026-12-02T12:00:00Z");
    const { prisma, runs } = makeInMemoryPrisma([
      {
        id: "wf-appr",
        spaceId: "space-1",
        name: "Sinal -> Aprovação -> WhatsApp",
        description: null,
        folder: null,
        defaultBotId: "bot-1",
        active: true,
        graph,
        version: 1,
        crons: [],
        timezone: "America/Sao_Paulo",
        nextRunAt: null,
        triggerKinds: ["signal"],
        webhookSecretHash: null,
        createdByUserId: "user-1",
        lastRunAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const sendText = vi.fn(
      async (_userId: string, _roomId: string, _text: string, _txnId: string) => undefined,
    );
    const deps = {
      prisma,
      runtime: makeFakeRuntime(() => '{"passed": true, "reason": "Expansão confirmada"}'),
      matrix: { sendText } as unknown as MatrixClient,
      resolveModel: async () => ({
        id: "gpt-4o-mini",
        provider: "openai",
        modelId: "gpt-4o-mini",
        apiKey: "fake",
      }),
      now: () => now,
    };

    // 1. Trigger executes up to approval and pauses cleanly
    const handlers = createAutomationHandlers(deps);
    const runRow = await prisma.automationRun.create({
      data: { spaceId: "space-1", workflowId: "wf-appr", triggerType: "signal", status: "queued" },
    });
    const paused = await executeWorkflowRun({
      prisma,
      spaceId: "space-1",
      workflowId: "wf-appr",
      runId: runRow.id,
      graph,
      triggerNodeId: "t1",
      triggerType: "signal",
      triggerPayload: {
        text: "Nova fábrica em Campinas",
        roomId: "!r:hs.example",
        userId: "user-1",
      },
      handlers,
      now: () => now,
    });
    expect(paused.status).toBe("waiting_approval");
    expect(paused.approvalId).toMatch(/^appr_/);
    expect(sendText).not.toHaveBeenCalled();

    // 2. Resume after human approves -> executes approved branch using cached upstream output
    const resumed = await resumeAutomationApprovalRun(deps, {
      spaceId: "space-1",
      runId: runRow.id,
      decision: "approved",
      handlers: {
        ...handlers,
        deliverOutput: async ({ message }) => {
          await sendText("user-1", "!r:hs.example", message, "txn-1");
          return { text: message };
        },
      },
    });
    expect(resumed.status).toBe("completed");
    expect(sendText).toHaveBeenCalledWith(
      "user-1",
      "!r:hs.example",
      "Oi! Vi o sinal: Nova fábrica em Campinas",
      "txn-1",
    );
    expect(runs.get(runRow.id)?.status).toBe("completed");

    // 3. Double-resume is refused atomically
    await expect(
      resumeAutomationApprovalRun(deps, {
        spaceId: "space-1",
        runId: runRow.id,
        decision: "approved",
      }),
    ).rejects.toThrow(/aguardando aprovação/);
  });

  it("claims scheduled workflows atomically across worker passes without double-firing", async () => {
    const dueAt = new Date("2026-12-02T12:00:00Z");
    const graph: WorkflowGraph = {
      version: 1,
      nodes: [
        {
          id: "sched",
          kind: "trigger",
          x: 0,
          y: 0,
          config: { triggerKind: "schedule", cron: "0 9 * * *" },
        },
        {
          id: "out",
          kind: "output",
          x: 250,
          y: 0,
          config: { target: "notify", title: "Bom dia", message: "Briefing pronto" },
        },
      ],
      edges: [{ id: "e1", from: "sched", to: "out", portType: "text" }],
    };

    const { prisma, workflows } = makeInMemoryPrisma([
      {
        id: "wf-cron",
        spaceId: "space-1",
        name: "Briefing Diário",
        description: null,
        folder: null,
        defaultBotId: null,
        active: true,
        graph,
        version: 1,
        crons: ["0 9 * * *"],
        timezone: "America/Sao_Paulo",
        nextRunAt: dueAt,
        triggerKinds: ["schedule"],
        webhookSecretHash: null,
        createdByUserId: "user-1",
        lastRunAt: null,
        createdAt: dueAt,
        updatedAt: dueAt,
      },
    ]);

    const deps = {
      prisma,
      runtime: makeFakeRuntime(() => ""),
      now: () => dueAt,
    };

    const first = await reconcileScheduledAutomationWorkflows(deps, {
      workerId: "worker-a",
      now: dueAt,
    });
    expect(first).toEqual({ claimed: 1, completed: 1, failed: 0 });
    expect(workflows.get("wf-cron")?.nextRunAt?.getTime()).toBeGreaterThan(dueAt.getTime());

    // Second worker polling at the same timestamp claims nothing because nextRunAt already advanced
    const second = await reconcileScheduledAutomationWorkflows(deps, {
      workerId: "worker-b",
      now: dueAt,
    });
    expect(second).toEqual({ claimed: 0, completed: 0, failed: 0 });
  });
});
