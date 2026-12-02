import type { AutomationRunEvent, WorkflowGraph } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { executeWorkflowRun } from "./workflow-runner.js";

const priceWatchGraph: WorkflowGraph = {
  version: 1,
  nodes: [
    {
      id: "trig",
      kind: "trigger",
      x: 0,
      y: 0,
      config: { triggerKind: "schedule", cron: "0 9 * * *" },
    },
    {
      id: "agent",
      kind: "agent",
      x: 250,
      y: 0,
      config: { botId: "bot-1", task: "Read {{trig.text}}" },
    },
    {
      id: "cond",
      kind: "condition",
      x: 500,
      y: 0,
      config: { mode: "deterministic", operator: "lt", compareValue: 100 },
    },
    {
      id: "out-yes",
      kind: "output",
      x: 750,
      y: -80,
      config: { target: "notify", title: "Queda de preço", message: "Novo valor: {{agent.text}}" },
    },
    {
      id: "out-no",
      kind: "output",
      x: 750,
      y: 80,
      config: { target: "notify", title: "Sem queda" },
    },
  ],
  edges: [
    { id: "e1", from: "trig", to: "agent", portType: "text" },
    { id: "e2", from: "agent", to: "cond", portType: "text" },
    { id: "e3", from: "cond", to: "out-yes", portType: "text", branch: "yes" },
    { id: "e4", from: "cond", to: "out-no", portType: "text", branch: "no" },
  ],
};

describe("executeWorkflowRun", () => {
  it("runs a DAG end-to-end, follows only the matching condition branch, skips the other, and streams events", async () => {
    const events: AutomationRunEvent[] = [];
    const deliverOutput = vi.fn(async () => ({ text: "sent" }));
    const runAgentStep = vi.fn(async ({ onDelta }: { onDelta?: (d: string) => void }) => {
      onDelta?.("85");
      return { text: "85", costMicros: 120 };
    });

    const result = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-1",
      runId: "run-1",
      graph: priceWatchGraph,
      triggerPayload: { text: "https://example.com/product" },
      handlers: { runAgentStep, deliverOutput },
      onEvent: (event) => events.push(event),
    });

    expect(result.status).toBe("completed");
    expect(result.totalCostMicros).toBe(120);
    expect(result.skippedNodeIds).toEqual(["out-no"]);
    expect(deliverOutput).toHaveBeenCalledTimes(1);
    expect(deliverOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "notify",
        title: "Queda de preço",
        message: "Novo valor: 85",
      }),
    );
    expect(events.some((e) => e.type === "step_delta" && e.textDelta === "85")).toBe(true);
    expect(events.some((e) => e.type === "step_skipped" && e.nodeId === "out-no")).toBe(true);
  });

  it("reuses cached upstream outputs when executing a single mid-graph step", async () => {
    const runAgentStep = vi.fn();
    const deliverOutput = vi.fn(async () => ({ text: "ok" }));

    const result = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-1",
      runId: "run-2",
      graph: priceWatchGraph,
      fromNodeId: "cond",
      seedOutputs: new Map<string, unknown>([
        ["trig", { text: "cached" }],
        ["agent", { text: "72" }],
      ]),
      handlers: { runAgentStep, deliverOutput },
    });

    expect(result.status).toBe("completed");
    expect(runAgentStep).not.toHaveBeenCalled();
    expect(deliverOutput).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Queda de preço", message: "Novo valor: 72" }),
    );
  });

  it("pauses on approval nodes and resumes downstream once approved", async () => {
    const graph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "trig", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
        { id: "appr", kind: "approval", x: 250, y: 0, config: { question: "Enviar mensagem?" } },
        { id: "out", kind: "output", x: 500, y: 0, config: { target: "whatsapp", message: "Oi!" } },
      ],
      edges: [
        { id: "e1", from: "trig", to: "appr", portType: "text" },
        { id: "e2", from: "appr", to: "out", portType: "text", branch: "approved" },
      ],
    };

    const deliverOutput = vi.fn(async () => ({ text: "delivered" }));
    const paused = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-appr",
      runId: "run-appr",
      graph,
      handlers: {
        requestApproval: vi.fn(async () => ({ approvalId: "ap-1" })),
        deliverOutput,
      },
    });
    expect(paused.status).toBe("waiting_approval");
    expect(paused.approvalId).toBe("ap-1");
    expect(deliverOutput).not.toHaveBeenCalled();

    const resumed = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-appr",
      runId: "run-appr",
      graph,
      fromNodeId: "appr",
      seedOutputs: new Map<string, unknown>([["trig", { text: "ok" }]]),
      approvalResolution: { nodeId: "appr", decision: "approved" },
      handlers: { deliverOutput },
    });
    expect(resumed.status).toBe("completed");
    expect(deliverOutput).toHaveBeenCalledTimes(1);
  });

  it("runs a WhatsApp Voice AI pipeline (audio trigger -> STT -> Agent -> TTS -> WhatsApp audio output)", async () => {
    const voiceGraph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "wa", kind: "trigger", x: 0, y: 0, config: { triggerKind: "whatsapp" } },
        {
          id: "is-audio",
          kind: "condition",
          x: 220,
          y: 0,
          config: { mode: "deterministic", operator: "has_audio" },
        },
        { id: "stt", kind: "voice", x: 440, y: 0, config: { operation: "stt" } },
        {
          id: "bot",
          kind: "agent",
          x: 660,
          y: 0,
          config: { botId: "bot-sales", task: "Responda ao cliente: {{stt.text}}" },
        },
        { id: "tts", kind: "voice", x: 880, y: 0, config: { operation: "tts" } },
        {
          id: "reply",
          kind: "output",
          x: 1100,
          y: 0,
          config: { target: "whatsapp", mode: "audio" },
        },
      ],
      edges: [
        { id: "e1", from: "wa", to: "is-audio", portType: "audio" },
        { id: "e2", from: "is-audio", to: "stt", portType: "audio", branch: "yes" },
        { id: "e3", from: "stt", to: "bot", portType: "text" },
        { id: "e4", from: "bot", to: "tts", portType: "text" },
        { id: "e5", from: "tts", to: "reply", portType: "audio" },
      ],
    };

    const runVoiceStep = vi.fn(
      async ({ operation, text }: { operation: "stt" | "tts"; text?: string }) => {
        if (operation === "stt") return { text: "Qual o preço do plano?" };
        return {
          text,
          audio: { mimeType: "audio/ogg; codecs=opus", base64: "T2dnUw==" },
        };
      },
    );
    const runAgentStep = vi.fn(async ({ task }: { task: string }) => {
      expect(task).toContain("Qual o preço do plano?");
      return { text: "Nosso plano começa em R$ 490 por mês." };
    });
    const deliverOutput = vi.fn(async () => ({ text: "sent_audio" }));

    const res = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-voice",
      runId: "run-voice",
      graph: voiceGraph,
      triggerPayload: {
        audio: {
          url: "mxc://homeserver/voice-1",
          mimeType: "audio/ogg; codecs=opus",
          durationMs: 4200,
        },
      },
      handlers: { runVoiceStep, runAgentStep, deliverOutput },
    });

    expect(res.status).toBe("completed");
    expect(runVoiceStep).toHaveBeenCalledTimes(2);
    expect(deliverOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "whatsapp",
        message: "Nosso plano começa em R$ 490 por mês.",
      }),
    );
  });

  it("blocks private/loopback URLs via SSRF protection on webhook_http outputs", async () => {
    const ssrfGraph: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "trig", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
        {
          id: "hook",
          kind: "output",
          x: 250,
          y: 0,
          config: { target: "webhook_http", url: "http://127.0.0.1:8080/internal" },
        },
      ],
      edges: [{ id: "e1", from: "trig", to: "hook", portType: "text" }],
    };

    const res = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-ssrf",
      runId: "run-ssrf",
      graph: ssrfGraph,
    });
    expect(res.status).toBe("failed");
    expect(res.error).toMatch(/blocked|private|loopback|local|refused/i);
  });

  it("cancels cleanly when AbortSignal is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const res = await executeWorkflowRun({
      spaceId: "space-1",
      workflowId: "wf-cancel",
      runId: "run-cancel",
      graph: priceWatchGraph,
      signal: controller.signal,
    });
    expect(res.status).toBe("cancelled");
  });
});
