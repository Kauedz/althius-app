import type { WorkflowGraph } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { createOpenBotWorkflowEngine, type OpenBotWorkflowProviders } from "./engine-runner.js";
import { createMemoryEngineStateStore, engineSnapshotsSupported } from "./engine-state.js";

const link = (from: string, to: string, branch?: "yes" | "no" | "approved" | "rejected") =>
  branch
    ? { id: `${from}.${branch}>${to}`, from, to, portType: "text" as const, branch }
    : { id: `${from}>${to}`, from, to, portType: "text" as const };

function providers(
  log: string[],
  extra: Partial<OpenBotWorkflowProviders> = {},
): OpenBotWorkflowProviders {
  return {
    runAgentStep: async ({ task }) => {
      log.push(`agent:${task}`);
      return { text: `resposta do agente: ${task}` };
    },
    runLlmStep: async ({ prompt }) => {
      log.push(`llm:${prompt.slice(0, 40)}`);
      return { text: "texto do llm" };
    },
    evaluateConditionWithLlm: async ({ rule }) => {
      log.push(`condition:${rule}`);
      return { passed: true };
    },
    deliverOutput: async ({ target, title, message }) => {
      log.push(`output:${target}:${title}:${message}`);
      return { text: message };
    },
    runAccountAction: async ({ action }) => {
      log.push(`account:${action}`);
      return { text: `ação ${action}` };
    },
    runVoiceStep: async ({ operation }) => {
      log.push(`voice:${operation}`);
      return { text: "voz" };
    },
    ...extra,
  };
}

const morningBrief: WorkflowGraph = {
  version: 1,
  nodes: [
    {
      id: "start",
      kind: "trigger",
      x: 0,
      y: 0,
      config: { triggerKind: "schedule", cron: "0 8 * * *" },
    },
    { id: "collect", kind: "agent", x: 400, y: 0, config: { task: "Resumo da manhã" } },
    { id: "send", kind: "output", x: 800, y: 0, config: { target: "notify", title: "Resumo" } },
  ],
  edges: [link("start", "collect"), link("collect", "send")],
};

describe.skipIf(!engineSnapshotsSupported)(
  "adaptador do motor de workflows clonado do OpenBot",
  () => {
    it("roda o modelo Resumo da manhã e grava o estado do espaço", async () => {
      const log: string[] = [];
      const state = createMemoryEngineStateStore();
      const engine = createOpenBotWorkflowEngine({ state, providers: providers(log) });
      const outcome = await engine.startRun({
        spaceId: "space-a",
        workflowId: "wf-1",
        workflowName: "Resumo da manhã",
        runId: "run-1",
        graph: morningBrief,
      });
      expect(outcome.status).toBe("completed");
      expect(outcome.nodes).toMatchObject({
        start: "completed",
        collect: "completed",
        send: "completed",
      });
      expect(log).toEqual([
        "agent:Resumo da manhã",
        "output:notify:Resumo:resposta do agente: Resumo da manhã",
      ]);
      const saved = await state.load("space-a");
      expect(saved.snapshot?.byteLength).toBeGreaterThan(0);
    });

    it("aprovação rejeitada sem aresta Rejeitado para a execução (OpenBot)", async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers(log),
      });
      const graph: WorkflowGraph = {
        version: 1,
        nodes: [
          { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
          { id: "a", kind: "approval", x: 300, y: 0, config: { question: "Enviar?" } },
          { id: "o", kind: "output", x: 600, y: 0, config: { target: "notify" } },
        ],
        edges: [link("t", "a"), link("a", "o", "approved")],
      };
      const paused = await engine.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph,
      });
      expect(paused.status).toBe("waiting_approval");
      expect(paused.approvalNodeId).toBe("a");
      const rejected = await engine.decide({ spaceId: "s", runId: "r", approved: false });
      expect(rejected.status).toBe("cancelled");
      expect(log).toEqual([]);
    });

    it("aprovação rejeitada com aresta Rejeitado segue essa aresta", async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers(log),
      });
      const graph: WorkflowGraph = {
        version: 1,
        nodes: [
          { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
          { id: "a", kind: "approval", x: 300, y: 0, config: { question: "Enviar?" } },
          {
            id: "ok",
            kind: "output",
            x: 600,
            y: -100,
            config: { target: "notify", title: "Aprovado" },
          },
          {
            id: "no",
            kind: "output",
            x: 600,
            y: 100,
            config: { target: "notify", title: "Rejeitado" },
          },
        ],
        edges: [link("t", "a"), link("a", "ok", "approved"), link("a", "no", "rejected")],
      };
      const paused = await engine.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph,
      });
      expect(paused.status).toBe("waiting_approval");
      const rejected = await engine.decide({ spaceId: "s", runId: "r", approved: false });
      expect(rejected.status).toBe("completed");
      expect(rejected.nodes.no).toBe("completed");
      expect(rejected.nodes.ok).toBe("skipped");
      expect(log).toEqual(["output:notify:Rejeitado:"]);
    });
  },
);
