import { describe, expect, it } from "vitest";
import { WorkflowGraphSchema } from "./automations.js";
import {
  althiusNodeOf,
  CADENCE_COLUMN,
  cadenceGraphStepPatches,
  compactCadenceLayout,
  defaultAlthiusNodeConfig,
  sequenceToCadenceGraph,
} from "./workflow-althius-nodes.js";

const step = (
  id: string,
  order: number,
  extra: Partial<{
    channel: "email" | "linkedin" | "whatsapp";
    condition: "connection_accepted" | "replied";
    branch: "yes" | "no";
    delayDays: number;
  }> = {},
) => ({
  id,
  order,
  channel: extra.channel ?? ("linkedin" as const),
  linkedinKind: "message" as const,
  contactId: null,
  delayDays: extra.delayDays ?? 0,
  title: `Passo ${order}`,
  subject: null,
  body: "Olá",
  status: "pending" as const,
  sentAt: null,
  condition: extra.condition ?? null,
  branch: extra.branch ?? null,
});

const sequence = {
  id: "seq-1",
  accountId: "acc-1",
  accountName: "Acme",
  steps: [
    step("s1", 1),
    step("s2", 2, { condition: "connection_accepted", branch: "yes", delayDays: 2 }),
    step("s3", 3, {
      condition: "connection_accepted",
      branch: "no",
      delayDays: 3,
      channel: "email",
    }),
    step("s4", 4, { condition: "replied", branch: "yes", delayDays: 2, channel: "email" }),
  ],
};

describe("Althius workflow nodes", () => {
  it("recognises Althius nodes only on account_action with althiusNode", () => {
    expect(
      althiusNodeOf({ kind: "account_action", config: defaultAlthiusNodeConfig("cadence_check") }),
    ).toBe("cadence_check");
    expect(althiusNodeOf({ kind: "account_action", config: { action: "add_note" } })).toBeNull();
    expect(althiusNodeOf({ kind: "agent", config: { althiusNode: "signal" } })).toBeNull();
  });

  it("draws a company's cadence with a check before the steps that wait on a question", () => {
    const graph = sequenceToCadenceGraph(sequence);
    expect(WorkflowGraphSchema.safeParse(graph).success).toBe(true);
    expect(graph.nodes.map((node) => node.id)).toEqual([
      "account-acc-1",
      "step-s1",
      "check-connection_accepted",
      "step-s2",
      "step-s3",
      "check-replied",
      "step-s4",
    ]);
    const from = (id: string) =>
      graph.edges.filter((e) => e.from === id).map((e) => [e.to, e.branch ?? null]);
    expect(from("account-acc-1")).toEqual([["step-s1", null]]);
    expect(from("step-s1")).toEqual([["check-connection_accepted", null]]);
    expect(from("check-connection_accepted")).toEqual([
      ["step-s2", "yes"],
      ["step-s3", "no"],
    ]);
    expect(from("step-s2")).toEqual([["check-replied", null]]);
    expect(from("check-replied")).toEqual([["step-s4", "yes"]]);
    expect(graph.nodes.find((node) => node.id === "step-s3")?.y).toBeGreaterThan(0);
    // The "no" step sits below the "yes" step of the same question, not in a column of its own.
    const x = (id: string) => graph.nodes.find((node) => node.id === id)?.x;
    expect(x("step-s3")).toBe(x("step-s2"));
    expect(CADENCE_COLUMN).toBe(276);
    expect(x("check-replied")).toBe((x("step-s2") ?? 0) + CADENCE_COLUMN);
  });

  it("writes back only the steps whose channel or delay changed on the canvas", () => {
    const graph = sequenceToCadenceGraph(sequence);
    const changed = {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === "step-s2" ? { ...node, config: { ...node.config, delayDays: 5 } } : node,
      ),
    };
    expect(cadenceGraphStepPatches(changed, sequence)).toEqual([
      { stepId: "s2", channel: "linkedin", linkedinKind: "message", delayDays: 5 },
    ]);
    expect(cadenceGraphStepPatches(graph, sequence)).toEqual([]);
  });
});

describe("compactCadenceLayout", () => {
  it("redraws a cadence saved with the old 440px columns on the compact 290px columns and drops the saved view", () => {
    const compact = sequenceToCadenceGraph(sequence);
    const legacy = {
      ...compact,
      nodes: compact.nodes.map((node) => ({
        ...node,
        x: (node.x / CADENCE_COLUMN) * 440,
        y: node.y > 0 ? 260 : 0,
      })),
      viewport: { x: 10, y: 10, zoom: 0.48 },
    };
    const result = compactCadenceLayout(legacy);
    expect(result.nodes.map((node) => [node.id, node.x, node.y])).toEqual(
      compact.nodes.map((node) => [node.id, node.x, node.y]),
    );
    expect(result.viewport).toBeUndefined();
    expect(compactCadenceLayout(compact)).toBe(compact);
  });
});
