import type {
  WorkflowDeterministicOperator,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowTriggerKind,
} from "@althius/contracts";
import {
  MAX_WORKFLOW_EXECUTABLE_NODES,
  WORKFLOW_ANNOTATION_NODE_KINDS,
  WORKFLOW_TRIGGER_KINDS,
} from "@althius/contracts";
import { nextCronDateAcross, validTimezoneOrUtc } from "./cron.js";

const ANNOTATION_SET: ReadonlySet<string> = new Set(WORKFLOW_ANNOTATION_NODE_KINDS);
const TRIGGER_KIND_SET: ReadonlySet<string> = new Set(WORKFLOW_TRIGGER_KINDS);
const FORBIDDEN_PATH_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** Maximum length of a user-supplied regex pattern in deterministic condition nodes. */
const MAX_CONDITION_REGEX_LENGTH = 200;

export function isExecutableNodeKind(kind: WorkflowNodeKind): boolean {
  return !ANNOTATION_SET.has(kind);
}

export type WorkflowValidationIssue = {
  code:
    | "duplicate_node_id"
    | "too_many_steps"
    | "unknown_edge_endpoint"
    | "self_loop"
    | "annotation_edge"
    | "cycle_detected"
    | "invalid_branch_source"
    | "invalid_schedule_cron";
  message: string;
  nodeIds?: string[];
  edgeId?: string;
};

export type WorkflowValidationResult =
  | { ok: true; topologicalOrder: string[] }
  | { ok: false; issues: WorkflowValidationIssue[] };

/**
 * Statically validates a visual automation graph before persisting or executing:
 * - unique node IDs and bounded executable step count
 * - valid edge endpoints between executable nodes only (annotations never execute)
 * - no self-loops or directed cycles (Kahn topological sort)
 * - branch edges (`yes`/`no`, `approved`/`rejected`) only leave `condition` or `approval` nodes
 * - valid cron expressions on `schedule` trigger nodes
 */
export function validateWorkflowGraph(
  graph: WorkflowGraph,
  timezone = "UTC",
): WorkflowValidationResult {
  const issues: WorkflowValidationIssue[] = [];
  const nodeById = new Map<string, WorkflowNode>();
  const executableIds: string[] = [];

  for (const node of graph.nodes) {
    if (nodeById.has(node.id)) {
      issues.push({
        code: "duplicate_node_id",
        message: `Duplicate node id "${node.id}".`,
        nodeIds: [node.id],
      });
      continue;
    }
    nodeById.set(node.id, node);
    if (isExecutableNodeKind(node.kind)) {
      executableIds.push(node.id);
    }
  }

  if (executableIds.length > MAX_WORKFLOW_EXECUTABLE_NODES) {
    issues.push({
      code: "too_many_steps",
      message: `Workflow exceeds the maximum of ${MAX_WORKFLOW_EXECUTABLE_NODES} executable steps.`,
    });
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of executableIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of graph.edges) {
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) {
      issues.push({
        code: "unknown_edge_endpoint",
        message: `Edge "${edge.id}" references a missing node.`,
        edgeId: edge.id,
      });
      continue;
    }
    if (edge.from === edge.to) {
      issues.push({
        code: "self_loop",
        message: `Node "${edge.from}" cannot connect to itself.`,
        nodeIds: [edge.from],
        edgeId: edge.id,
      });
      continue;
    }
    if (!isExecutableNodeKind(fromNode.kind) || !isExecutableNodeKind(toNode.kind)) {
      issues.push({
        code: "annotation_edge",
        message: `Edge "${edge.id}" cannot connect annotation nodes.`,
        edgeId: edge.id,
      });
      continue;
    }
    if (edge.branch) {
      const validConditionBranch =
        fromNode.kind === "condition" && (edge.branch === "yes" || edge.branch === "no");
      const validApprovalBranch =
        fromNode.kind === "approval" && (edge.branch === "approved" || edge.branch === "rejected");
      if (!validConditionBranch && !validApprovalBranch) {
        issues.push({
          code: "invalid_branch_source",
          message: `Branch "${edge.branch}" is not valid on a "${fromNode.kind}" node.`,
          nodeIds: [fromNode.id],
          edgeId: edge.id,
        });
      }
    }
    adj.get(edge.from)?.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const tz = validTimezoneOrUtc(timezone);
  const now = new Date();
  for (const node of graph.nodes) {
    if (node.kind !== "trigger") continue;
    if (node.config.triggerKind !== "schedule") continue;
    const cron = typeof node.config.cron === "string" ? node.config.cron.trim() : "";
    if (!cron) continue;
    try {
      const next = nextCronDateAcross([cron], now, tz);
      if (!next) {
        issues.push({
          code: "invalid_schedule_cron",
          message: `Invalid schedule cron "${cron}" on trigger "${node.id}".`,
          nodeIds: [node.id],
        });
      }
    } catch {
      issues.push({
        code: "invalid_schedule_cron",
        message: `Invalid schedule cron "${cron}" on trigger "${node.id}".`,
        nodeIds: [node.id],
      });
    }
  }

  // Kahn topological sort to detect directed cycles deterministically.
  const queue: string[] = [];
  for (const id of executableIds) {
    if ((inDegree.get(id) ?? 0) === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    order.push(current);
    for (const next of adj.get(current) ?? []) {
      const remaining = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  if (order.length < executableIds.length) {
    const visited = new Set(order);
    const cycleNodes = executableIds.filter((id) => !visited.has(id));
    issues.push({
      code: "cycle_detected",
      message: `Workflow contains a cycle involving: ${cycleNodes.join(", ")}.`,
      nodeIds: cycleNodes,
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, topologicalOrder: order };
}

export type WorkflowExecutionPlan = {
  /** Executable nodes in topological order that belong to this run scope (excluding reused upstream). */
  orderedNodeIds: string[];
  /** Upstream node IDs whose prior outputs are reused (only non-empty when running from `fromNodeId`). */
  reusedNodeIds: string[];
  /** Executable nodes keyed by ID. */
  nodeById: Map<string, WorkflowNode>;
  /** Incoming edges keyed by target node ID. */
  incomingByNode: Map<string, WorkflowEdge[]>;
  /** Outgoing edges keyed by source node ID. */
  outgoingByNode: Map<string, WorkflowEdge[]>;
};

/**
 * Computes the topological execution plan for a full run (from `triggerNodeId` or entry nodes)
 * or a partial run (from `fromNodeId`, reusing cached upstream outputs where available).
 */
export function computeWorkflowExecutionPlan(
  graph: WorkflowGraph,
  options: {
    triggerNodeId?: string | null;
    fromNodeId?: string | null;
    completedOutputs?: ReadonlySet<string>;
  } = {},
): WorkflowExecutionPlan {
  const validation = validateWorkflowGraph(graph);
  if (!validation.ok) {
    throw new Error(validation.issues.map((issue) => issue.message).join(" "));
  }

  const nodeById = new Map<string, WorkflowNode>();
  for (const node of graph.nodes) {
    if (isExecutableNodeKind(node.kind)) nodeById.set(node.id, node);
  }

  const incomingByNode = new Map<string, WorkflowEdge[]>();
  const outgoingByNode = new Map<string, WorkflowEdge[]>();
  for (const id of nodeById.keys()) {
    incomingByNode.set(id, []);
    outgoingByNode.set(id, []);
  }
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) continue;
    outgoingByNode.get(edge.from)?.push(edge);
    incomingByNode.get(edge.to)?.push(edge);
  }

  const reachForward = (roots: string[]): Set<string> => {
    const visited = new Set<string>();
    const stack = [...roots];
    while (stack.length > 0) {
      const id = stack.pop();
      if (!id || visited.has(id) || !nodeById.has(id)) continue;
      visited.add(id);
      for (const edge of outgoingByNode.get(id) ?? []) {
        if (!visited.has(edge.to)) stack.push(edge.to);
      }
    }
    return visited;
  };

  const reused = new Set<string>();
  let scope: Set<string>;

  if (options.fromNodeId && nodeById.has(options.fromNodeId)) {
    const downstream = reachForward([options.fromNodeId]);
    const answered = options.completedOutputs ?? new Set<string>();
    scope = new Set(downstream);

    // Pull in missing upstream dependencies if they do not have cached outputs yet.
    const pending = [...downstream];
    while (pending.length > 0) {
      const id = pending.pop();
      if (!id) break;
      for (const edge of incomingByNode.get(id) ?? []) {
        if (scope.has(edge.from) || reused.has(edge.from)) continue;
        if (answered.has(edge.from)) {
          reused.add(edge.from);
        } else {
          scope.add(edge.from);
          pending.push(edge.from);
        }
      }
    }
  } else if (options.triggerNodeId && nodeById.has(options.triggerNodeId)) {
    scope = reachForward([options.triggerNodeId]);
  } else {
    const triggers = [...nodeById.values()]
      .filter((node) => node.kind === "trigger")
      .map((node) => node.id);
    scope = triggers.length > 0 ? reachForward(triggers) : new Set(nodeById.keys());
  }

  const orderedNodeIds = validation.topologicalOrder.filter((id) => scope.has(id));
  const reusedNodeIds = validation.topologicalOrder.filter((id) => reused.has(id));

  return {
    orderedNodeIds,
    reusedNodeIds,
    nodeById,
    incomingByNode,
    outgoingByNode,
  };
}

function lookupPath(root: Record<string, unknown>, rawPath: string): unknown {
  const segments = rawPath
    .split(".")
    .map((part) => part.trim())
    .filter(Boolean);
  let cursor: unknown = root;
  for (const segment of segments) {
    if (FORBIDDEN_PATH_KEYS.has(segment)) return undefined;
    if (cursor === null || cursor === undefined || typeof cursor !== "object") return undefined;
    if (!Object.hasOwn(cursor, segment)) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function formatTemplateValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

/**
 * Safely interpolates `{{path.to.value}}` placeholders inside prompts, URLs, and messages.
 * Missing paths resolve to an empty string; prototype properties are blocked.
 */
export function interpolateWorkflowTemplate(
  template: string,
  variables: Record<string, unknown>,
): string {
  if (!template.includes("{{")) return template;
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, rawPath: string) =>
    formatTemplateValue(lookupPath(variables, rawPath)),
  );
}

export type DeterministicConditionSpec = {
  operator: WorkflowDeterministicOperator;
  /** Optional dotted field path to read from the upstream value (defaults to `text` or whole value). */
  field?: string | null;
  /** Comparison value for binary operators (`contains`, `equals`, `gt`, `matches_regex`, etc.). */
  compareValue?: string | number | boolean | null;
};

/**
 * Evaluates a zero-cost deterministic condition against an upstream step output.
 */
export function evaluateDeterministicCondition(
  spec: DeterministicConditionSpec,
  input: unknown,
): boolean {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;

  if (spec.operator === "has_audio") {
    if (!record) return false;
    return Boolean(
      record.audio || record.audioUrl || record.mimeType?.toString().startsWith("audio/"),
    );
  }

  const rawValue = spec.field
    ? record
      ? lookupPath(record, spec.field)
      : undefined
    : record && "text" in record
      ? record.text
      : input;

  const text = formatTemplateValue(rawValue).trim();
  const expected =
    spec.compareValue === null || spec.compareValue === undefined ? "" : String(spec.compareValue);

  switch (spec.operator) {
    case "is_empty":
      return text.length === 0;
    case "is_not_empty":
      return text.length > 0;
    case "contains":
      return text.toLowerCase().includes(expected.toLowerCase());
    case "not_contains":
      return !text.toLowerCase().includes(expected.toLowerCase());
    case "equals":
      return text.toLowerCase() === expected.trim().toLowerCase();
    case "not_equals":
      return text.toLowerCase() !== expected.trim().toLowerCase();
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const left = typeof rawValue === "number" ? rawValue : Number(text.replace(",", "."));
      const right =
        typeof spec.compareValue === "number"
          ? spec.compareValue
          : Number(expected.replace(",", "."));
      if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
      if (spec.operator === "gt") return left > right;
      if (spec.operator === "gte") return left >= right;
      if (spec.operator === "lt") return left < right;
      return left <= right;
    }
    case "matches_regex": {
      if (!expected || expected.length > MAX_CONDITION_REGEX_LENGTH) return false;
      try {
        return new RegExp(expected, "i").test(text);
      } catch {
        return false;
      }
    }
  }
}

export type WorkflowTriggerMetadata = {
  triggerKinds: WorkflowTriggerKind[];
  crons: string[];
  nextRunAt: Date | null;
};

/**
 * Extracts indexed trigger kinds, cron schedules, and the next scheduled run time from a graph
 * so both the Calendar view and the Worker scheduler can query workflows directly in Postgres.
 */
export function extractWorkflowTriggerMetadata(
  graph: WorkflowGraph,
  timezone = "America/Sao_Paulo",
  now: Date = new Date(),
  active = true,
): WorkflowTriggerMetadata {
  const kinds = new Set<WorkflowTriggerKind>();
  const crons = new Set<string>();

  for (const node of graph.nodes) {
    if (node.kind !== "trigger") continue;
    const rawKind =
      typeof node.config.triggerKind === "string" ? node.config.triggerKind : "manual";
    const kind: WorkflowTriggerKind = TRIGGER_KIND_SET.has(rawKind)
      ? (rawKind as WorkflowTriggerKind)
      : "manual";
    kinds.add(kind);
    if (kind === "schedule" && typeof node.config.cron === "string" && node.config.cron.trim()) {
      crons.add(node.config.cron.trim());
    }
  }

  const cronList = [...crons];
  let nextRunAt: Date | null = null;
  if (active && cronList.length > 0) {
    try {
      nextRunAt = nextCronDateAcross(cronList, now, validTimezoneOrUtc(timezone));
    } catch {
      nextRunAt = null;
    }
  }

  return {
    triggerKinds: [...kinds],
    crons: cronList,
    nextRunAt,
  };
}
