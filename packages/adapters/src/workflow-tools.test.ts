import { toolRequiresExplicitApproval } from "@althius/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  workflows: new Map<string, Record<string, unknown>>(),
  created: [] as unknown[],
}));

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof import("@althius/db")>()),
  listAutomationWorkflows: vi.fn(async () => [...db.workflows.values()]),
  getAutomationWorkflow: vi.fn(
    async (_p: unknown, _s: string, id: string) => db.workflows.get(id) ?? null,
  ),
  listAutomationRuns: vi.fn(async () => [{ id: "run-1", status: "completed", error: null }]),
  createAutomationWorkflow: vi.fn(
    async (_p: unknown, spaceId: string, input: Record<string, unknown>) => {
      db.created.push(input);
      return workflow({ id: "wf-new", spaceId, name: input.name as string });
    },
  ),
  updateAutomationWorkflow: vi.fn(
    async (_p: unknown, _s: string, input: { id: string; name?: string }) => {
      const found = db.workflows.get(input.id);
      return found ? { ...found, ...(input.name ? { name: input.name } : {}) } : null;
    },
  ),
}));

const { workflowCreate, workflowGet, workflowList, workflowRun, workflowUpdate } = await import(
  "./workflow-tools.js"
);
const { buildAppViewLink } = await import("./descoberta-tools.js");
const { selectBuiltinToolsForRun } = await import("./run-tool-selection.js");

function workflow(extra: Record<string, unknown> = {}) {
  return {
    id: "wf-1",
    spaceId: "s1",
    name: "Bom dia",
    description: null,
    folder: null,
    defaultBotId: null,
    active: true,
    graph: {
      version: 1,
      nodes: [
        { id: "t", kind: "trigger", x: 0, y: 0, config: { triggerKind: "manual" } },
        { id: "o", kind: "output", x: 280, y: 0, config: { target: "notify", message: "Oi" } },
        { id: "n", kind: "note", x: 0, y: 200, config: { text: "lembrete" } },
      ],
      edges: [{ id: "e", from: "t", to: "o", portType: "text" }],
    },
    version: 1,
    crons: [],
    timezone: "America/Sao_Paulo",
    nextRunAt: null,
    triggerKinds: ["manual"],
    webhookConfigured: false,
    createdByUserId: null,
    lastRunAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...extra,
  };
}

const prisma = {} as never;

beforeEach(() => {
  db.workflows.clear();
  db.workflows.set("wf-1", workflow());
  db.created = [];
});

describe("the bot's workflow tools", () => {
  it("lists workflows with their steps, leaving notes out", async () => {
    expect(await workflowList(prisma, "s1")).toEqual({
      workflows: [expect.objectContaining({ id: "wf-1", name: "Bom dia", steps: 2, active: true })],
    });
  });

  it("reads one workflow with its graph and latest runs", async () => {
    const read = await workflowGet(prisma, "s1", { id: "wf-1" });
    expect(read).toMatchObject({ id: "wf-1", recentRuns: [{ id: "run-1", status: "completed" }] });
    expect(await workflowGet(prisma, "s1", { id: "nope" })).toEqual({
      error: "Workflow not found.",
    });
  });

  it("creates a workflow from a valid graph and refuses a broken one with the reason", async () => {
    const graph = workflow().graph;
    expect(
      await workflowCreate(prisma, { spaceId: "s1", userId: "u1" }, { name: "Novo", graph }),
    ).toMatchObject({ created: true, id: "wf-new", name: "Novo" });
    const refused = await workflowCreate(
      prisma,
      { spaceId: "s1", userId: "u1" },
      { name: "Ruim", graph: { nodes: [{ id: "x", kind: "teleport", x: 0, y: 0 }], edges: [] } },
    );
    expect(refused).toMatchObject({ error: expect.stringContaining("graph.nodes.0.kind") });
    expect(db.created).toHaveLength(1);
  });

  it("updates a workflow it can find", async () => {
    expect(await workflowUpdate(prisma, "s1", { id: "wf-1", name: "Boa tarde" })).toMatchObject({
      updated: true,
      name: "Boa tarde",
    });
    expect(await workflowUpdate(prisma, "s1", { id: "nope", name: "X" })).toEqual({
      error: "Workflow not found.",
    });
  });

  it("runs a workflow through the deployment's starter, and only where workflows run", async () => {
    const start = vi.fn(async () => ({ runId: "run-9", workflowName: "Bom dia" }));
    expect(await workflowRun({ start }, "s1", { id: "wf-1", payload: { a: 1 } })).toEqual({
      started: true,
      runId: "run-9",
      workflow: "Bom dia",
    });
    expect(start).toHaveBeenCalledWith({ spaceId: "s1", workflowId: "wf-1", payload: { a: 1 } });
    expect(await workflowRun(undefined, "s1", { id: "wf-1" })).toEqual({
      error: "Workflows are not available here.",
    });
  });

  it("is offered only where workflows run, and a run or a key removal is confirmed on a card", () => {
    const names = (workflowsEnabled: boolean) =>
      selectBuiltinToolsForRun({
        workflowsEnabled,
        graphicalToolsAllowed: false,
        groupId: null,
        trigger: "user",
        semanticMemoryEnabled: false,
        messagingChannelRun: false,
      }).map((tool) => tool.name);
    expect(names(true)).toEqual(expect.arrayContaining(["workflow_create", "workflow_run"]));
    expect(names(false)).not.toContain("workflow_create");
    expect(names(false)).toContain("provider_keys_list");
    expect(toolRequiresExplicitApproval("workflow_run")).toBe(true);
    expect(toolRequiresExplicitApproval("provider_key_remove")).toBe(true);
  });
});

describe("links the bot posts to settings and workflows", () => {
  it("opens a settings section or the connector store on the current page", () => {
    expect(buildAppViewLink({ view: "settings", section: "models" })).toMatchObject({
      block: { view: "settings", path: "?settings=models" },
    });
    expect(buildAppViewLink({ view: "settings", section: "integrations" })).toMatchObject({
      block: { path: "?integrations" },
    });
    expect(buildAppViewLink({ view: "settings", section: "hacker" })).toMatchObject({
      error: expect.stringContaining("section must be one of"),
    });
    expect(buildAppViewLink({ view: "automations" })).toMatchObject({
      block: { path: "/app/automations", label: "Abrir Fluxos" },
    });
  });
});
