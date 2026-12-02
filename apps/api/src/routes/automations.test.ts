import type { Actor, WorkflowGraph } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@althius.test",
  isDeploymentOwner: false,
};

const now = new Date("2026-12-02T12:00:00.000Z");

const sampleGraph: WorkflowGraph = {
  version: 1,
  nodes: [
    { id: "trig-1", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
    {
      id: "out-1",
      kind: "output",
      x: 320,
      y: 0,
      config: { target: "notify", title: "Alerta", message: "Oi {{trig-1.text}}" },
    },
  ],
  edges: [{ id: "e1", from: "trig-1", to: "out-1", portType: "text" }],
};

function workflowRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "wf-1",
    spaceId: "space-1",
    name: "Monitor de preço",
    description: null,
    folder: null,
    defaultBotId: "bot-1",
    active: true,
    graph: sampleGraph,
    version: 1,
    crons: [],
    timezone: "America/Sao_Paulo",
    nextRunAt: null,
    triggerKinds: ["manual"],
    webhookSecretHash: null,
    createdByUserId: "user-1",
    lastRunAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function setup(
  prisma: Record<string, unknown>,
  automationHandlers?: RouterDeps["automationHandlers"],
) {
  return createRouterClient(
    createRouter({
      prisma,
      env: { agentRuntime: "scripted" },
      ...(automationHandlers ? { automationHandlers } : {}),
    } as unknown as RouterDeps),
    { context: { actor } },
  );
}

describe("automations & customSignals API", () => {
  it("lists workflows strictly inside the actor's space", async () => {
    const findMany = vi.fn(async () => [workflowRow()]);
    const client = setup({ automationWorkflow: { findMany } });

    const list = await client.automations.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe("Monitor de preço");
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { spaceId: "space-1" } }),
    );
  });

  it("rejects creating a workflow whose graph contains a cycle", async () => {
    const create = vi.fn();
    const client = setup({ automationWorkflow: { create } });

    await expect(
      client.automations.create({
        name: "Cyclic",
        graph: {
          version: 1,
          nodes: [
            { id: "a", kind: "agent", x: 0, y: 0, config: {} },
            { id: "b", kind: "agent", x: 200, y: 0, config: {} },
          ],
          edges: [
            { id: "e1", from: "a", to: "b", portType: "text" },
            { id: "e2", from: "b", to: "a", portType: "text" },
          ],
        },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(create).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND when reading a workflow from another space", async () => {
    const client = setup({
      automationWorkflow: { findFirst: vi.fn(async () => null) },
    });

    await expect(client.automations.get({ id: "wf-other" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("triggers a run, streams events over subscribeRun, and records completed steps", async () => {
    const stepUpsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({
      id: `step-${create.nodeId}`,
      spaceId: "space-1",
      runId: "run-1",
      nodeId: create.nodeId,
      nodeKind: create.nodeKind,
      status: create.status,
      input: create.input ?? null,
      output: create.output ?? null,
      artifacts: [],
      branchTaken: null,
      durationMs: create.durationMs ?? 0,
      costMicros: 0,
      error: null,
      startedAt: now,
      finishedAt: now,
      createdAt: now,
      updatedAt: now,
    }));
    const runRow = {
      id: "run-1",
      spaceId: "space-1",
      workflowId: "wf-1",
      triggerNodeId: "trig-1",
      triggerType: "manual",
      triggerPayload: { text: "mundo" },
      startedFromNodeId: null,
      status: "queued",
      approvalId: null,
      leaseOwner: null,
      leaseUntil: null,
      totalCostMicros: 0,
      error: null,
      startedAt: null,
      finishedAt: null,
      createdAt: now,
      updatedAt: now,
      steps: [],
    };
    const deliverOutput = vi.fn(async () => ({ text: "delivered" }));
    const client = setup(
      {
        automationWorkflow: {
          findFirst: vi.fn(async () => workflowRow()),
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
        automationRun: {
          create: vi.fn(async () => runRow),
          findFirst: vi.fn(async () => runRow),
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
        automationStepRun: {
          upsert: stepUpsert,
        },
      },
      { deliverOutput },
    );

    const run = await client.automations.run({
      workflowId: "wf-1",
      payload: { text: "mundo" },
    });
    expect(run.id).toBe("run-1");

    const iterator = await client.automations.subscribeRun({ runId: "run-1" });
    const received: string[] = [];
    for await (const event of iterator) {
      received.push(event.type);
    }

    expect(received).toContain("run_started");
    expect(received).toContain("step_completed");
    expect(received[received.length - 1]).toBe("run_completed");
    expect(deliverOutput).toHaveBeenCalledWith(
      expect.objectContaining({ target: "notify", title: "Alerta", message: "Oi mundo" }),
    );
  });

  it("creates and deletes custom signal definitions scoped by spaceId", async () => {
    const create = vi.fn(async () => ({
      id: "cs-1",
      spaceId: "space-1",
      name: "Expansão logística",
      description: "Detecta novos CDs no Sudeste",
      sources: ["open_web", "pncp"],
      keywords: ["centro de distribuição", "novo galpão"],
      rubricPrompt: "Confirmar abertura de novo CD nos últimos 60 dias",
      watchUrl: null,
      scheduleCron: "0 8 * * 1-5",
      timezone: "America/Sao_Paulo",
      active: true,
      workflowId: "wf-1",
      createdByUserId: "user-1",
      createdAt: now,
      updatedAt: now,
    }));
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const client = setup({
      customSignalDefinition: { create, deleteMany },
    });

    const signal = await client.customSignals.create({
      name: "Expansão logística",
      description: "Detecta novos CDs no Sudeste",
      sources: ["open_web", "pncp"],
      keywords: ["centro de distribuição", "novo galpão"],
      rubricPrompt: "Confirmar abertura de novo CD nos últimos 60 dias",
      scheduleCron: "0 8 * * 1-5",
      workflowId: "wf-1",
    });
    expect(signal.id).toBe("cs-1");
    expect(signal.sources).toEqual(["open_web", "pncp"]);

    const del = await client.customSignals.delete({ id: "cs-1" });
    expect(del).toEqual({ deleted: true });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "cs-1", spaceId: "space-1" } });
  });

  it("lists pending automation approvals and resumes a waiting run on approval", async () => {
    const approvalGraph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "t1", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
        { id: "a1", kind: "approval", x: 200, y: 0, config: { question: "Enviar mensagem?" } },
        {
          id: "o1",
          kind: "output",
          x: 400,
          y: 0,
          config: { target: "notify", title: "Aprovado", message: "Enviado: {{t1.text}}" },
        },
      ],
      edges: [
        { id: "e1", from: "t1", to: "a1", portType: "text" },
        { id: "e2", from: "a1", to: "o1", portType: "text", branch: "approved" },
      ],
    };

    const pausedRun = {
      id: "run-appr-1",
      spaceId: "space-1",
      workflowId: "wf-appr",
      triggerNodeId: "t1",
      triggerType: "manual",
      startedFromNodeId: null,
      status: "waiting_approval",
      approvalId: "appr_1",
      totalCostMicros: 0,
      error: null,
      startedAt: now,
      finishedAt: null,
      createdAt: now,
      updatedAt: now,
      workflow: { name: "Fluxo com aprovação" },
      steps: [
        {
          id: "s1",
          spaceId: "space-1",
          runId: "run-appr-1",
          nodeId: "t1",
          nodeKind: "trigger",
          status: "completed",
          input: null,
          output: { text: "proposta final" },
          artifacts: [],
          branchTaken: null,
          durationMs: 2,
          costMicros: 0,
          error: null,
          startedAt: now,
          finishedAt: now,
          createdAt: now,
        },
        {
          id: "s2",
          spaceId: "space-1",
          runId: "run-appr-1",
          nodeId: "a1",
          nodeKind: "approval",
          status: "waiting_approval",
          input: { text: "proposta final" },
          output: { question: "Enviar mensagem?", approvalId: "appr_1" },
          artifacts: [],
          branchTaken: null,
          durationMs: null,
          costMicros: 0,
          error: null,
          startedAt: now,
          finishedAt: null,
          createdAt: now,
        },
      ],
    };

    const deliverOutput = vi.fn(async () => ({ text: "sent" }));
    const stepUpsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({
      id: "step-resumed",
      ...create,
      artifacts: [],
      branchTaken: create.branchTaken ?? null,
      durationMs: 1,
      costMicros: 0,
      error: null,
      startedAt: now,
      finishedAt: now,
    }));

    const client = setup(
      {
        automationWorkflow: {
          findFirst: vi.fn(async () => workflowRow({ id: "wf-appr", graph: approvalGraph })),
        },
        automationRun: {
          findMany: vi.fn(async () => [pausedRun]),
          findFirst: vi.fn(async () => pausedRun),
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
        automationStepRun: {
          upsert: stepUpsert,
        },
      },
      { deliverOutput },
    );

    const pending = await client.automations.listPendingApprovals();
    expect(pending).toEqual([
      expect.objectContaining({
        runId: "run-appr-1",
        workflowId: "wf-appr",
        workflowName: "Fluxo com aprovação",
        question: "Enviar mensagem?",
      }),
    ]);

    const resumed = await client.automations.resolveApproval({
      runId: "run-appr-1",
      decision: "approved",
    });
    expect(resumed.status).toBe("running");

    const iterator = await client.automations.subscribeRun({ runId: "run-appr-1" });
    const events: string[] = [];
    for await (const event of iterator) {
      events.push(event.type);
    }
    expect(events[events.length - 1]).toBe("run_completed");
    expect(deliverOutput).toHaveBeenCalledWith(
      expect.objectContaining({ target: "notify", message: "Enviado: proposta final" }),
    );
  });
});
