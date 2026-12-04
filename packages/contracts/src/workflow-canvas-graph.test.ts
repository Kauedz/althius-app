import { describe, expect, it } from "vitest";
import { canLink, dropKinds, edgePath, linkEdge, removeNode } from "./workflow-canvas-graph.js";

const node = (id: string, kind: "trigger" | "agent" | "condition" | "output" | "note") => ({
  id,
  kind,
  x: 0,
  y: 0,
  config: {},
});

describe("canvas wires (OpenBot ports)", () => {
  it("links an output to an input once, never a node to itself or two outputs", () => {
    const graph = { nodes: [node("a", "trigger"), node("b", "agent")], edges: [] };
    const out = { node: "a", side: "out", type: "text" } as const;
    const into = { node: "b", side: "in", type: "text" } as const;
    expect(canLink(graph, out, into)).toBe(true);
    expect(canLink(graph, out, { node: "a", side: "in", type: "text" })).toBe(false);
    expect(canLink(graph, out, { node: "b", side: "out", type: "text" })).toBe(false);
    expect(canLink({ ...graph, edges: [linkEdge(out, into)] }, into, out)).toBe(false);
  });

  it("keeps the branch of a condition output on the edge", () => {
    const edge = linkEdge(
      { node: "c", side: "out", type: "text", branch: "no" },
      { node: "o", side: "in", type: "text" },
    );
    expect(edge).toMatchObject({ from: "c", to: "o", branch: "no" });
  });

  it("offers only kinds with an input when a wire from an output is dropped on empty canvas", () => {
    const kinds = dropKinds({ node: "a", side: "out", type: "text" }, [
      "trigger",
      "agent",
      "output",
    ]);
    expect(kinds).toContain("agent");
    expect(kinds).toContain("output");
    expect(kinds).not.toContain("trigger");
  });

  it("removes a node with its wires", () => {
    const graph = {
      version: 1 as const,
      nodes: [node("a", "trigger"), node("b", "agent")],
      edges: [{ id: "e", from: "a", to: "b", portType: "text" as const }],
    };
    expect(removeNode(graph, "b").edges).toEqual([]);
  });

  it("draws the OpenBot cubic curve", () => {
    expect(edgePath({ x: 0, y: 0 }, { x: 200, y: 50 })).toBe("M 0 0 C 100 0, 100 50, 200 50");
  });
});
