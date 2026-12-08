import type { WorkflowGraph } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { createOpenBotWorkflowEngine } from "./engine-runner.js";
import { createMemoryEngineStateStore, engineSnapshotsSupported } from "./engine-state.js";

const graph: WorkflowGraph = {
  version: 1,
  nodes: [
    {
      id: "start",
      kind: "trigger",
      x: 0,
      y: 0,
      config: { triggerKind: "schedule", cron: "0 8 * * *" },
    },
    { id: "collect", kind: "agent", x: 400, y: 0, config: { task: "Resumo" } },
    { id: "send", kind: "output", x: 800, y: 0, config: { target: "notify", title: "Resumo" } },
  ],
  edges: [
    { id: "e1", from: "start", to: "collect", portType: "text" },
    { id: "e2", from: "collect", to: "send", portType: "text" },
  ],
};

describe.skipIf(!engineSnapshotsSupported)("gatilhos agendados no motor clonado", () => {
  it("dispara o fluxo agendado quando o cron vence e não dispara de novo no mesmo horário", async () => {
    const log: string[] = [];
    const engine = createOpenBotWorkflowEngine({
      state: createMemoryEngineStateStore(),
      timezone: "America/Sao_Paulo",
      providers: {
        runAgentStep: async () => {
          log.push("agent");
          return { text: "ok" };
        },
        deliverOutput: async () => {
          log.push("output");
          return { text: "ok" };
        },
      },
    });
    const workflows = [{ id: "wf", name: "Resumo", graph, active: true }];
    let created = 0;
    const createRun = async () => `sched-run-${++created}`;
    // First pass only arms the trigger (next due is computed from now).
    const armed = await engine.processDueSchedules({
      spaceId: "s",
      workflows,
      createRun,
      now: new Date(Date.now() - 60_000), // 06:00 São Paulo
    });
    expect(armed).toEqual([]);
    const due = await engine.processDueSchedules({
      spaceId: "s",
      workflows,
      createRun,
      now: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), // 08:00 São Paulo
    });
    expect(due).toHaveLength(1);
    expect(due[0]?.outcome.status, JSON.stringify({ due, log })).toBe("completed");
    expect(log).toEqual(["agent", "output"]);
    const again = await engine.processDueSchedules({
      spaceId: "s",
      workflows,
      createRun,
      now: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 30_000),
    });
    expect(again).toEqual([]);
  });

  it("fluxo inativo não dispara", async () => {
    const engine = createOpenBotWorkflowEngine({
      state: createMemoryEngineStateStore(),
      providers: {
        runAgentStep: async () => ({ text: "ok" }),
        deliverOutput: async () => ({ text: "ok" }),
      },
    });
    const workflows = [{ id: "wf", name: "Resumo", graph, active: false }];
    await engine.processDueSchedules({
      spaceId: "s",
      workflows,
      createRun: async () => "r",
      now: new Date(Date.now() - 60_000),
    });
    const due = await engine.processDueSchedules({
      spaceId: "s",
      workflows,
      createRun: async () => "r",
      now: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    });
    expect(due).toEqual([]);
  });
});
