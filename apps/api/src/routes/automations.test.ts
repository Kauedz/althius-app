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

/** In-memory stand-in for openbot_workflow_engine_states (per-space snapshot of the cloned engine). */
function engineStateDelegate() {
  const rows = new Map<string, Record<string, unknown>>();
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(where)) {
      if (key === "OR") {
        const clauses = value as Array<Record<string, unknown>>;
        if (!clauses.some((clause) => matches(row, clause))) return false;
        continue;
      }
      if (value && typeof value === "object" && "lt" in (value as Record<string, unknown>)) {
        const current = row[key] as Date | null;
        if (!current || !(current < (value as { lt: Date }).lt)) return false;
        continue;
      }
      if ((row[key] ?? null) !== value) return false;
    }
    return true;
  };
  return {
    findUnique: vi.fn(
      async ({ where }: { where: { spaceId: string } }) => rows.get(where.spaceId) ?? null,
    ),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { revision: 0, lockOwner: null, lockUntil: null, links: {}, ...data };
      rows.set(String(data.spaceId), row);
      return row;
    }),
    upsert: vi.fn(
      async ({
        where,
        create,
      }: {
        where: { spaceId: string };
        create: Record<string, unknown>;
      }) => {
        if (!rows.has(where.spaceId))
          rows.set(where.spaceId, { revision: 0, lockOwner: null, lockUntil: null, ...create });
        return rows.get(where.spaceId);
      },
    ),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const row of rows.values()) {
          if (!matches(row, where)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      },
    ),
  };
}

function setup(
  prisma: Record<string, unknown>,
  automationHandlers?: RouterDeps["automationHandlers"],
) {
  return createRouterClient(
    createRouter({
      prisma: { openBotWorkflowEngineState: engineStateDelegate(), ...prisma },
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
});
