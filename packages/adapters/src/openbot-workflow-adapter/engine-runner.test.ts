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

    it("uma aprovação libera só o conteúdo aprovado, no caminho da própria saída", async () => {
      const sends: Array<{ title: string; message: string; approved: unknown }> = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers([], {
          deliverOutput: async (input) => {
            sends.push({ title: input.title, message: input.message, approved: input.approved });
            return { text: input.message };
          },
        }),
      });
      const graph: WorkflowGraph = {
        version: 1,
        nodes: [
          { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
          { id: "draft", kind: "agent", x: 200, y: 0, config: { task: "Rascunho" } },
          { id: "a", kind: "approval", x: 400, y: 0, config: { question: "Enviar?" } },
          {
            id: "o1",
            kind: "output",
            x: 600,
            y: 0,
            config: { target: "whatsapp", title: "aprovada" },
          },
          { id: "rewrite", kind: "llm", x: 600, y: 200, config: { prompt: "Reescreva" } },
          {
            id: "o2",
            kind: "output",
            x: 800,
            y: 200,
            config: { target: "whatsapp", title: "reescrita" },
          },
        ],
        edges: [
          link("t", "draft"),
          link("draft", "a"),
          link("a", "o1", "approved"),
          link("a", "rewrite", "approved"),
          link("rewrite", "o2"),
        ],
      };
      const paused = await engine.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph,
      });
      expect(paused.status).toBe("waiting_approval");
      await engine.decide({ spaceId: "s", runId: "r", approved: true });
      expect(sends).toEqual(
        expect.arrayContaining([
          { title: "aprovada", message: "resposta do agente: Rascunho", approved: true },
          // The rewrite was never shown to the approver, so the approval does not cover it.
          { title: "reescrita", message: "texto do llm", approved: false },
        ]),
      );
      expect(sends).toHaveLength(2);
    });

    it("uma aprovação em outro ramo não libera uma saída fora do seu caminho", async () => {
      const sends: Array<{ title: string; approved: unknown }> = [];
      const engine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers([], {
          deliverOutput: async (input) => {
            sends.push({ title: input.title, approved: input.approved });
            return { text: input.message };
          },
        }),
      });
      const graph: WorkflowGraph = {
        version: 1,
        nodes: [
          { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
          { id: "draft", kind: "agent", x: 200, y: 0, config: { task: "Rascunho" } },
          { id: "a", kind: "approval", x: 400, y: 0, config: { question: "Enviar?" } },
          { id: "note", kind: "output", x: 600, y: 0, config: { target: "notify", title: "nota" } },
          {
            id: "other",
            kind: "output",
            x: 800,
            y: 0,
            config: { target: "email", title: "outro" },
          },
        ],
        edges: [
          link("t", "draft"),
          link("draft", "a"),
          link("a", "note", "approved"),
          // Same text, but this e-mail hangs off the draft, not the approval.
          link("draft", "other"),
          link("note", "other"),
        ],
      };
      await engine.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph,
      });
      await engine.decide({ spaceId: "s", runId: "r", approved: true });
      expect(sends).toContainEqual({ title: "outro", approved: false });
    });

    it("webhook sem aprovação não dispara; com o conteúdo aprovado, dispara", async () => {
      const requests: string[] = [];
      const safeHttpRequest = (async (url: string, request: { body?: string }) => {
        requests.push(`${url} ${request.body ?? ""}`);
        return { status: 200, headers: {}, body: new TextEncoder().encode("ok") };
      }) as unknown as OpenBotWorkflowProviders["safeHttpRequest"];
      const webhook = {
        id: "hook",
        kind: "output" as const,
        x: 600,
        y: 0,
        config: { target: "webhook_http", url: "https://hooks.example.test/in" },
      };
      const unapproved = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers([], { safeHttpRequest }),
      });
      await unapproved.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph: {
          version: 1,
          nodes: [
            { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
            { id: "draft", kind: "agent", x: 200, y: 0, config: { task: "Rascunho" } },
            webhook,
          ],
          edges: [link("t", "draft"), link("draft", "hook")],
        },
      });
      expect(requests).toEqual([]);

      const approvedEngine = createOpenBotWorkflowEngine({
        state: createMemoryEngineStateStore(),
        providers: providers([], { safeHttpRequest }),
      });
      await approvedEngine.startRun({
        spaceId: "s",
        workflowId: "w",
        workflowName: "W",
        runId: "r",
        graph: {
          version: 1,
          nodes: [
            { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
            { id: "draft", kind: "agent", x: 200, y: 0, config: { task: "Rascunho" } },
            { id: "a", kind: "approval", x: 400, y: 0, config: { question: "Enviar?" } },
            webhook,
          ],
          edges: [link("t", "draft"), link("draft", "a"), link("a", "hook", "approved")],
        },
      });
      await approvedEngine.decide({ spaceId: "s", runId: "r", approved: true });
      expect(requests).toHaveLength(1);
      expect(requests[0]).toContain("resposta do agente: Rascunho");
    });
  },
);
