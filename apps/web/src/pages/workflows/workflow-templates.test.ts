import { WorkflowGraphSchema } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { templateGraph, templateThumb, WORKFLOW_TEMPLATES } from "./workflow-templates";

const t = (key: string) => key;

describe("workflow templates (OpenBot workflow-start)", () => {
  it("offers the five Althius templates", () => {
    expect(WORKFLOW_TEMPLATES.map((template) => template.id)).toEqual([
      "morningBrief",
      "weeklyReport",
      "priceWatch",
      "followSignals",
      "cadence",
    ]);
  });

  it("builds graphs the Althius contract accepts, with every edge between existing nodes", () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const graph = templateGraph(template, t);
      expect(WorkflowGraphSchema.safeParse(graph).success).toBe(true);
      const ids = new Set(graph.nodes.map((node) => node.id));
      for (const edge of graph.edges) {
        expect(ids.has(edge.from)).toBe(true);
        expect(ids.has(edge.to)).toBe(true);
      }
    }
  });

  it("schedules the morning brief at 08:00 and the weekly report on Friday 16:00", () => {
    const morning = templateGraph(WORKFLOW_TEMPLATES[0]!, t);
    expect(morning.nodes[0]?.config).toMatchObject({ triggerKind: "schedule", cron: "0 8 * * *" });
    const weekly = templateGraph(WORKFLOW_TEMPLATES[1]!, t);
    expect(weekly.nodes[0]?.config).toMatchObject({ triggerKind: "schedule", cron: "0 16 * * 5" });
  });

  it("draws the cadence with the accepted/not accepted branches", () => {
    const cadence = WORKFLOW_TEMPLATES.find((template) => template.id === "cadence")!;
    const graph = templateGraph(cadence, t);
    expect(
      graph.edges.filter((edge) => edge.from === "accepted").map((edge) => edge.branch),
    ).toEqual(["yes", "no"]);
  });

  it("fits the thumbnail inside the OpenBot thumb box", () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const thumb = templateThumb(template);
      for (const node of thumb.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.x + node.width).toBeLessThanOrEqual(240.001);
        expect(node.y + node.height).toBeLessThanOrEqual(100.001);
      }
    }
  });
});
