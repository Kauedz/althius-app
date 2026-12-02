import type { WorkflowGraph } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  computeWorkflowExecutionPlan,
  evaluateDeterministicCondition,
  extractWorkflowTriggerMetadata,
  interpolateWorkflowTemplate,
  validateWorkflowGraph,
} from "./workflow-dag.js";

const linearGraph: WorkflowGraph = {
  version: 1,
  nodes: [
    {
      id: "trig-1",
      kind: "trigger",
      x: 0,
      y: 0,
      config: { triggerKind: "schedule", cron: "0 9 * * *" },
    },
    {
      id: "agent-1",
      kind: "agent",
      x: 300,
      y: 0,
      config: { botId: "bot-1", task: "Check {{trig-1.text}}" },
    },
    {
      id: "cond-1",
      kind: "condition",
      x: 600,
      y: 0,
      config: { mode: "deterministic", operator: "lt", compareValue: 100 },
    },
    {
      id: "out-yes",
      kind: "output",
      x: 900,
      y: -100,
      config: { target: "notify", title: "Price drop" },
    },
    {
      id: "out-no",
      kind: "output",
      x: 900,
      y: 100,
      config: { target: "notify", title: "No drop" },
    },
    { id: "note-1", kind: "note", x: 600, y: 260, config: { text: "Sticky documentation note" } },
  ],
  edges: [
    { id: "e1", from: "trig-1", to: "agent-1", portType: "text" },
    { id: "e2", from: "agent-1", to: "cond-1", portType: "text" },
    { id: "e3", from: "cond-1", to: "out-yes", portType: "text", branch: "yes", label: "Sim" },
    { id: "e4", from: "cond-1", to: "out-no", portType: "text", branch: "no", label: "Não" },
  ],
};

describe("workflow-dag", () => {
  it("validates a clean DAG with annotations and returns topological order excluding annotations", () => {
    const res = validateWorkflowGraph(linearGraph, "America/Sao_Paulo");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.topologicalOrder).toEqual(["trig-1", "agent-1", "cond-1", "out-yes", "out-no"]);
      expect(res.topologicalOrder).not.toContain("note-1");
    }
  });

  it("rejects directed cycles, self-loops, annotation edges, and invalid branch sources", () => {
    const cyclic: WorkflowGraph = {
      version: 1,
      nodes: [
        { id: "a", kind: "agent", x: 0, y: 0, config: {} },
        { id: "b", kind: "agent", x: 200, y: 0, config: {} },
        { id: "n", kind: "note", x: 400, y: 0, config: {} },
      ],
      edges: [
        { id: "e1", from: "a", to: "b", portType: "text", branch: "yes" },
        { id: "e2", from: "b", to: "a", portType: "text" },
        { id: "e3", from: "a", to: "n", portType: "text" },
      ],
    };

    const res = validateWorkflowGraph(cyclic);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const codes = res.issues.map((issue) => issue.code);
      expect(codes).toContain("cycle_detected");
      expect(codes).toContain("invalid_branch_source");
      expect(codes).toContain("annotation_edge");
    }
  });

  it("computes partial execution plans from a single step, reusing cached upstream outputs", () => {
    const plan = computeWorkflowExecutionPlan(linearGraph, {
      fromNodeId: "cond-1",
      completedOutputs: new Set(["trig-1", "agent-1"]),
    });
    expect(plan.reusedNodeIds).toEqual(["agent-1"]);
    expect(plan.orderedNodeIds).toEqual(["cond-1", "out-yes", "out-no"]);
  });

  it("pulls in uncached upstream nodes when running from a mid-graph step", () => {
    const plan = computeWorkflowExecutionPlan(linearGraph, {
      fromNodeId: "cond-1",
      completedOutputs: new Set(["trig-1"]),
    });
    expect(plan.reusedNodeIds).toEqual(["trig-1"]);
    expect(plan.orderedNodeIds).toEqual(["agent-1", "cond-1", "out-yes", "out-no"]);
  });

  it("interpolates templates safely and blocks prototype traversal", () => {
    const rendered = interpolateWorkflowTemplate(
      "Conta {{trigger.company.name}} falou: {{agent-1.text}} ({{__proto__.polluted}})",
      {
        trigger: { company: { name: "Acme" } },
        "agent-1": { text: "Preço R$ 89" },
      },
    );
    expect(rendered).toBe("Conta Acme falou: Preço R$ 89 ()");
  });

  it("evaluates deterministic conditions including numeric comparisons and has_audio", () => {
    expect(
      evaluateDeterministicCondition({ operator: "lt", compareValue: 100 }, { text: "89,50" }),
    ).toBe(true);
    expect(
      evaluateDeterministicCondition({ operator: "lt", compareValue: 100 }, { text: "150" }),
    ).toBe(false);
    expect(
      evaluateDeterministicCondition(
        { operator: "contains", compareValue: "urgente" },
        { text: "Pedido URGENTE" },
      ),
    ).toBe(true);
    expect(
      evaluateDeterministicCondition(
        { operator: "has_audio" },
        { audio: { url: "mxc://server/audio1", mimeType: "audio/ogg" } },
      ),
    ).toBe(true);
    expect(evaluateDeterministicCondition({ operator: "has_audio" }, { text: "Só texto" })).toBe(
      false,
    );
  });

  it("extracts trigger kinds, cron schedules, and nextRunAt for calendar & scheduler indexing", () => {
    const now = new Date("2026-12-02T10:00:00.000Z"); // 07:00 America/Sao_Paulo
    const meta = extractWorkflowTriggerMetadata(linearGraph, "America/Sao_Paulo", now, true);
    expect(meta.triggerKinds).toEqual(["schedule"]);
    expect(meta.crons).toEqual(["0 9 * * *"]);
    expect(meta.nextRunAt?.toISOString()).toBe("2026-12-02T12:00:00.000Z");

    const paused = extractWorkflowTriggerMetadata(linearGraph, "America/Sao_Paulo", now, false);
    expect(paused.nextRunAt).toBeNull();
  });
});
