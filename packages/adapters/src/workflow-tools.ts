import type { ConnectorTool } from "@althius/adapter-kit";
import {
  type AutomationWorkflow,
  CreateAutomationWorkflowInput,
  UpdateAutomationWorkflowInput,
  WORKFLOW_ANNOTATION_NODE_KINDS,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  createAutomationWorkflow,
  getAutomationWorkflow,
  listAutomationRuns,
  listAutomationWorkflows,
  updateAutomationWorkflow,
} from "@althius/db";
import type { ZodError } from "zod";

/**
 * The bot builds, edits and runs the space's workflows (Automações) the way a person does on the canvas, so a request
 * such as "crie um fluxo que todo dia às 9h..." needs no clicks. Copied in spirit from OpenBot's workflow tools; the
 * graph is Althius's own, validated by the same contract as the canvas.
 */
export const WORKFLOW_TOOL_NAMES = [
  "workflow_list",
  "workflow_get",
  "workflow_create",
  "workflow_update",
  "workflow_run",
] as const;
export const WORKFLOW_TOOL_NAMES_SET: ReadonlySet<string> = new Set(WORKFLOW_TOOL_NAMES);

/** Starts a workflow by hand; the deployment provides it only where workflows run. */
export interface WorkflowStarter {
  start(input: {
    spaceId: string;
    workflowId: string;
    payload?: Record<string, unknown> | null;
  }): Promise<{ runId: string; workflowName: string } | null>;
}

const GRAPH_GUIDE =
  "graph is {version:1, nodes:[{id, kind, x, y, label?, config}], edges:[{id, from, to, branch?}]}. Node kinds and config: " +
  "trigger {triggerKind: manual|schedule|signal|whatsapp|email|funnel_event|webhook, cron? (5 fields, for schedule)}; " +
  "agent {task, botId?}; llm {prompt, system?}; " +
  "condition {mode: llm, rule} or {mode: deterministic, operator, field?, compareValue?} with edges branch yes|no; " +
  "approval {question} with edges branch approved|rejected; " +
  "output {target: notify|bot_chat|whatsapp|email|webhook_http, title?, message} (messages may use {{variables}}); " +
  "account_action {action: move_stage|add_signal|add_note|start_sequence, ...}. " +
  "Start with one trigger, connect steps left to right (x grows by about 280), and keep ids short and unique.";

const graphSchema = {
  type: "object",
  description: GRAPH_GUIDE,
  properties: {
    version: { type: "integer", enum: [1] },
    nodes: { type: "array", items: { type: "object" } },
    edges: { type: "array", items: { type: "object" } },
  },
  required: ["nodes", "edges"],
};

export const WORKFLOW_TOOLS: ConnectorTool[] = [
  {
    name: "workflow_list",
    description:
      "List the space's workflows (Automações): id, name, whether it is on, its triggers, next and last run, and how many steps it has.",
    inputSchema: { type: "object", properties: {} },
    readOnly: true,
  },
  {
    name: "workflow_get",
    description:
      "Read one workflow with its whole graph and its five latest runs. Read it before editing, and send the whole graph back with workflow_update.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Workflow id." } },
      required: ["id"],
    },
    readOnly: true,
  },
  {
    name: "workflow_create",
    description: `Create a workflow. It starts off unless active is true; turn it on only when the person asked. ${GRAPH_GUIDE}`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", maxLength: 120 },
        description: { type: "string", maxLength: 500 },
        active: { type: "boolean" },
        timezone: { type: "string", description: "IANA timezone for schedules." },
        defaultBotId: { type: "string", description: "Bot that runs agent steps without a botId." },
        graph: graphSchema,
      },
      required: ["name"],
    },
  },
  {
    name: "workflow_update",
    description:
      "Change a workflow: its name, description, whether it is on, its timezone, or its whole graph (read it with workflow_get first and send every node and edge back).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string", maxLength: 120 },
        description: { type: "string", maxLength: 500 },
        active: { type: "boolean" },
        timezone: { type: "string" },
        defaultBotId: { type: "string" },
        graph: graphSchema,
      },
      required: ["id"],
    },
  },
  {
    name: "workflow_run",
    description:
      "Run a workflow now, from its manual trigger, as the Executar button does. Its steps may send messages, so the person confirms each run on a card. Returns the run id; the steps go on in the background and show in Automações.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Workflow id." },
        payload: { type: "object", description: "Optional input the trigger hands to the steps." },
      },
      required: ["id"],
    },
  },
];

type WorkflowDb = Pick<PrismaClient, "automationWorkflow" | "automationRun">;

const ANNOTATIONS: ReadonlySet<string> = new Set(WORKFLOW_ANNOTATION_NODE_KINDS);

function summary(workflow: AutomationWorkflow) {
  return {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    active: workflow.active,
    triggers: workflow.triggerKinds,
    nextRunAt: workflow.nextRunAt,
    lastRunAt: workflow.lastRunAt,
    steps: workflow.graph.nodes.filter((node) => !ANNOTATIONS.has(node.kind)).length,
  };
}

function invalid(error: ZodError): { error: string } {
  const issues = error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`);
  return { error: `Invalid workflow: ${issues.join("; ")}` };
}

function failed(cause: unknown): { error: string } {
  return { error: cause instanceof Error ? cause.message : "The workflow could not be saved." };
}

const id = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export async function workflowList(db: WorkflowDb, spaceId: string) {
  const workflows = await listAutomationWorkflows(db, spaceId);
  return { workflows: workflows.map(summary) };
}

export async function workflowGet(db: WorkflowDb, spaceId: string, args: Record<string, unknown>) {
  const workflow = await getAutomationWorkflow(db, spaceId, id(args.id));
  if (!workflow) return { error: "Workflow not found." };
  const runs = await listAutomationRuns(db, spaceId, { workflowId: workflow.id, limit: 5 });
  return {
    ...summary(workflow),
    timezone: workflow.timezone,
    defaultBotId: workflow.defaultBotId,
    graph: workflow.graph,
    recentRuns: runs.map((run) => ({ id: run.id, status: run.status, error: run.error })),
  };
}

export async function workflowCreate(
  db: WorkflowDb,
  actor: { spaceId: string; userId: string | null },
  args: Record<string, unknown>,
) {
  const parsed = CreateAutomationWorkflowInput.safeParse(args);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const created = await createAutomationWorkflow(db, actor.spaceId, parsed.data, {
      userId: actor.userId,
    });
    return { created: true, ...summary(created) };
  } catch (cause) {
    return failed(cause);
  }
}

export async function workflowUpdate(
  db: WorkflowDb,
  spaceId: string,
  args: Record<string, unknown>,
) {
  const parsed = UpdateAutomationWorkflowInput.safeParse(args);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const updated = await updateAutomationWorkflow(db, spaceId, parsed.data);
    if (!updated) return { error: "Workflow not found." };
    return { updated: true, ...summary(updated) };
  } catch (cause) {
    return failed(cause);
  }
}

export async function workflowRun(
  starter: WorkflowStarter | undefined,
  spaceId: string,
  args: Record<string, unknown>,
) {
  if (!starter) return { error: "Workflows are not available here." };
  const payload =
    args.payload && typeof args.payload === "object" && !Array.isArray(args.payload)
      ? (args.payload as Record<string, unknown>)
      : null;
  try {
    const started = await starter.start({ spaceId, workflowId: id(args.id), payload });
    if (!started) return { error: "Workflow not found." };
    return { started: true, runId: started.runId, workflow: started.workflowName };
  } catch (cause) {
    return failed(cause);
  }
}
