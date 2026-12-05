// E2E do motor clonado do OpenBot com provedores simulados: os 5 modelos de fluxo e cada item do menu "Adicionar nó".

import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from "@althius/contracts";
import {
  ADD_GROUPS,
  ALTHIUS_WORKFLOW_NODES,
  althiusNodeKind,
  defaultAlthiusNodeConfig,
} from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { createOpenBotWorkflowEngine, type OpenBotWorkflowProviders } from "./engine-runner.js";
import { createMemoryEngineStateStore, engineSnapshotsSupported } from "./engine-state.js";

type Branch = WorkflowEdge["branch"];
const link = (from: string, to: string, branch?: Branch): WorkflowEdge =>
  branch
    ? { id: `${from}.${branch}>${to}`, from, to, portType: "text", branch }
    : { id: `${from}>${to}`, from, to, portType: "text" };
const node = (
  id: string,
  kind: WorkflowNode["kind"],
  config: Record<string, unknown> = {},
  x = 0,
): WorkflowNode => ({
  id,
  kind,
  x,
  y: 0,
  config,
});

function mockProviders(
  log: string[],
  cadence: Record<string, boolean> = {},
): OpenBotWorkflowProviders {
  return {
    runAgentStep: async ({ task }) => {
      log.push(`agent:${task}`);
      return { text: `agente(${task})` };
    },
    runLlmStep: async ({ prompt }) => {
      log.push("llm");
      return { text: `llm(${prompt.includes("--- input ---") ? "com entrada" : "sem entrada"})` };
    },
    evaluateConditionWithLlm: async ({ rule }) => {
      log.push(`condition:${rule}`);
      return { passed: !rule.includes("não") };
    },
    evaluateCadenceCheck: async ({ condition }) => {
      log.push(`cadence:${condition}`);
      return cadence[condition] ?? false;
    },
    deliverOutput: async ({ target, message }) => {
      log.push(`output:${target}:${message}`);
      return { text: message };
    },
    runAccountAction: async ({ action, config }) => {
      log.push(`account:${config.althiusNode ?? action}`);
      return { text: `conta(${action})` };
    },
    runVoiceStep: async ({ operation }) => {
      log.push(`voice:${operation}`);
      return { text: "voz" };
    },
  };
}

const templates: Record<string, WorkflowGraph> = {
  morningBrief: {
    version: 1,
    nodes: [
      node("start", "trigger", { triggerKind: "schedule", cron: "0 8 * * *" }),
      node("collect", "agent", { task: "Resumo da manhã" }, 440),
      node("send", "output", { target: "notify", title: "Resumo" }, 920),
    ],
    edges: [link("start", "collect"), link("collect", "send")],
  },
  weeklyReport: {
    version: 1,
    nodes: [
      node("friday", "trigger", { triggerKind: "schedule", cron: "0 16 * * 5" }),
      node("sum", "agent", { task: "Relatório semanal" }, 440),
      node("check", "approval", { question: "Enviar o relatório?" }, 920),
      node("post", "output", { target: "notify", title: "Relatório" }, 1360),
    ],
    edges: [link("friday", "sum"), link("sum", "check"), link("check", "post", "approved")],
  },
  priceWatch: {
    version: 1,
    nodes: [
      node("morning", "trigger", { triggerKind: "schedule", cron: "0 9 * * *" }),
      node("read", "agent", { task: "Ler preços" }, 440),
      node("lower", "condition", { rule: "O preço baixou" }, 920),
      node("alert", "output", { target: "notify", title: "Preço baixou" }, 1360),
    ],
    edges: [link("morning", "read"), link("read", "lower"), link("lower", "alert", "yes")],
  },
  followSignals: {
    version: 1,
    nodes: [
      node("signal", "trigger", { triggerKind: "signal" }),
      node("explain", "agent", { task: "Explicar o sinal" }, 440),
      node("notify", "output", { target: "notify", title: "Sinal" }, 920),
    ],
    edges: [link("signal", "explain"), link("explain", "notify")],
  },
  cadence: {
    version: 1,
    nodes: [
      node("start", "trigger", { triggerKind: "manual" }),
      { ...node("invite", "account_action", defaultAlthiusNodeConfig("cadence_step"), 440) },
      {
        ...node("accepted", "condition", defaultAlthiusNodeConfig("cadence_check"), 880),
      },
      node(
        "message",
        "account_action",
        { ...defaultAlthiusNodeConfig("cadence_step"), channel: "linkedin" },
        1320,
      ),
      node(
        "retry",
        "account_action",
        { ...defaultAlthiusNodeConfig("cadence_step"), channel: "email" },
        1320,
      ),
      {
        ...node(
          "replied",
          "condition",
          { althiusNode: "cadence_check", condition: "replied" },
          1760,
        ),
      },
      node("handoff", "output", { target: "notify" }, 2200),
    ],
    edges: [
      link("start", "invite"),
      link("invite", "accepted"),
      link("accepted", "message", "yes"),
      link("accepted", "retry", "no"),
      link("message", "replied"),
      link("replied", "handoff", "yes"),
    ],
  },
};

describe.skipIf(!engineSnapshotsSupported)(
  "E2E: 5 modelos no motor clonado (provedores simulados)",
  () => {
    it("Resumo da manhã, Seguir sinais", async () => {
      for (const id of ["morningBrief", "followSignals"] as const) {
        const log: string[] = [];
        const engine = createOpenBotWorkflowEngine({
          state: createMemoryEngineStateStore(),
          providers: mockProviders(log),
        });
        const outcome = await engine.startRun({
          spaceId: "s",
          workflowId: id,
          workflowName: id,
          runId: `run-${id}`,
          graph: templates[id]!,
        });
        expect(outcome.status, id).toBe("completed");
        expect(
          Object.values(outcome.nodes).every((status) => status === "completed"),
          JSON.stringify(outcome.nodes),
        ).toBe(true);
      }
    });

    it("Relatório semanal: espera aprovação e, aprovado, envia", async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(log),
      });
      const paused = await engine.startRun({
        spaceId: "s",
        workflowId: "weekly",
        workflowName: "Relatório semanal",
        runId: "run-weekly",
        graph: templates.weeklyReport!,
      });
      expect(paused.status).toBe("waiting_approval");
      expect(paused.nodes.check).toBe("waiting_approval");
      const done = await engine.decide({ spaceId: "s", runId: "run-weekly", approved: true });
      expect(done.status).toBe("completed");
      expect(done.nodes.post).toBe("completed");
      expect(log.some((line) => line.startsWith("output:notify"))).toBe(true);
    });

    it("Relatório semanal: rejeitado sem aresta Rejeitado para (OpenBot)", async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(log),
      });
      await engine.startRun({
        spaceId: "s",
        workflowId: "weekly",
        workflowName: "Relatório semanal",
        runId: "run-weekly",
        graph: templates.weeklyReport!,
      });
      const stopped = await engine.decide({ spaceId: "s", runId: "run-weekly", approved: false });
      expect(stopped.status).toBe("cancelled");
      expect(log.some((line) => line.startsWith("output:"))).toBe(false);
    });

    it("Vigia de preço: condição sim leva ao alerta", async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(log),
      });
      const outcome = await engine.startRun({
        spaceId: "s",
        workflowId: "price",
        workflowName: "Vigia de preço",
        runId: "run-price",
        graph: templates.priceWatch!,
      });
      expect(outcome.status).toBe("completed");
      expect(outcome.nodes.alert).toBe("completed");
    });

    it("Cadência: aceito e respondeu -> passa para a pessoa; não aceito -> segunda tentativa", async () => {
      const accepted: string[] = [];
      const engineA = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(accepted, { connection_accepted: true, replied: true }),
      });
      const a = await engineA.startRun({
        spaceId: "s",
        workflowId: "cadence",
        workflowName: "Cadência",
        runId: "run-cadence-a",
        graph: templates.cadence!,
      });
      expect(a.status).toBe("completed");
      expect(a.nodes.message).toBe("completed");
      expect(a.nodes.retry).toBe("skipped");
      expect(a.nodes.handoff).toBe("completed");

      const notAccepted: string[] = [];
      const engineB = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(notAccepted, { connection_accepted: false }),
      });
      const b = await engineB.startRun({
        spaceId: "s",
        workflowId: "cadence",
        workflowName: "Cadência",
        runId: "run-cadence-b",
        graph: templates.cadence!,
      });
      expect(b.status).toBe("completed");
      expect(b.nodes.retry).toBe("completed");
      expect(b.nodes.message).toBe("skipped");
    });
  },
);

describe.skipIf(!engineSnapshotsSupported)("E2E: cada item do menu Adicionar nó roda", () => {
  const items = [
    ...ADD_GROUPS.flatMap((group) => group.kinds.map((kind) => ({ id: kind as string, kind }))),
    ...ALTHIUS_WORKFLOW_NODES.map((althius) => ({
      id: althius as string,
      kind: althiusNodeKind(althius),
    })),
  ];

  for (const item of items) {
    it(`nó ${item.id}`, async () => {
      const log: string[] = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: mockProviders(log, { connection_accepted: true, replied: true }),
      });
      const althius = ALTHIUS_WORKFLOW_NODES.find((candidate) => candidate === item.id);
      const middleConfig: Record<string, unknown> = althius
        ? defaultAlthiusNodeConfig(althius)
        : item.kind === "trigger"
          ? { triggerKind: "manual" }
          : item.kind === "llm"
            ? { prompt: "Resuma" }
            : item.kind === "agent"
              ? { task: "Faça" }
              : item.kind === "condition"
                ? { rule: "Sempre sim" }
                : item.kind === "approval"
                  ? { question: "Ok?" }
                  : item.kind === "output"
                    ? { target: "notify", title: "Saída" }
                    : item.kind === "voice"
                      ? { operation: "tts", text: "Olá" }
                      : item.kind === "account_action"
                        ? { action: "add_note", text: "Nota" }
                        : item.kind === "media"
                          ? { caption: "Imagem", url: "https://example.com/a.png" }
                          : {};
      const graph: WorkflowGraph = {
        version: 1,
        nodes: [
          node("start", "trigger", { triggerKind: "manual" }),
          node("middle", item.kind, middleConfig, 400),
          node("end", "output", { target: "notify", title: "Fim" }, 800),
        ],
        edges:
          item.kind === "trigger"
            ? [link("middle", "end")]
            : item.kind === "condition" || althius === "cadence_check"
              ? [link("start", "middle"), link("middle", "end", "yes")]
              : [link("start", "middle"), link("middle", "end")],
      };
      if (item.kind === "trigger")
        graph.nodes = graph.nodes.filter((candidate) => candidate.id !== "start");
      let outcome = await engine.startRun({
        spaceId: "s",
        workflowId: `wf-${item.id}`,
        workflowName: item.id,
        runId: `run-${item.id}`,
        graph,
      });
      if (outcome.status === "waiting_approval") {
        outcome = await engine.decide({ spaceId: "s", runId: `run-${item.id}`, approved: true });
      }
      expect(outcome.status, JSON.stringify({ outcome, log })).toBe("completed");
      expect(outcome.nodes.middle, JSON.stringify(outcome.nodes)).toBe("completed");
      expect(outcome.nodes.end, JSON.stringify(outcome.nodes)).toBe("completed");
    });
  }
});
