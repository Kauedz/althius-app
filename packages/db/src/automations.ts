import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type {
  AutomationPendingApproval,
  AutomationRun,
  AutomationRunStatus,
  AutomationStepRun,
  AutomationStepStatus,
  AutomationWorkflow,
  CreateAutomationWorkflowInput,
  CreateCustomSignalInput,
  CustomSignalDefinition,
  CustomSignalSourceKind,
  UpdateAutomationWorkflowInput,
  UpdateCustomSignalInput,
  WorkflowEdgeBranch,
  WorkflowGraph,
  WorkflowNodeKind,
  WorkflowTriggerKind,
} from "@althius/contracts";
import {
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_STEP_STATUSES,
  CUSTOM_SIGNAL_SOURCE_KINDS,
  WORKFLOW_EDGE_BRANCHES,
  WORKFLOW_NODE_KINDS,
  WORKFLOW_TRIGGER_KINDS,
  WorkflowGraphSchema,
} from "@althius/contracts";
import {
  extractWorkflowTriggerMetadata,
  validateWorkflowGraph,
  validTimezoneOrUtc,
} from "@althius/core";
import type { PrismaClient } from "./client.js";
import type {
  AutomationRun as AutomationRunRow,
  AutomationStepRun as AutomationStepRunRow,
  AutomationWorkflow as AutomationWorkflowRow,
  CustomSignalDefinition as CustomSignalRow,
  Prisma,
} from "./generated/prisma/client.js";

const DEFAULT_GRAPH: WorkflowGraph = { version: 1, nodes: [], edges: [] };
const RUN_STATUS_SET: ReadonlySet<string> = new Set(AUTOMATION_RUN_STATUSES);
const STEP_STATUS_SET: ReadonlySet<string> = new Set(AUTOMATION_STEP_STATUSES);
const NODE_KIND_SET: ReadonlySet<string> = new Set(WORKFLOW_NODE_KINDS);
const TRIGGER_KIND_SET: ReadonlySet<string> = new Set(WORKFLOW_TRIGGER_KINDS);
const BRANCH_SET: ReadonlySet<string> = new Set(WORKFLOW_EDGE_BRANCHES);
const CUSTOM_SOURCE_SET: ReadonlySet<string> = new Set(CUSTOM_SIGNAL_SOURCE_KINDS);

export function hashAutomationWebhookSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Timing-safe verification of a webhook bearer/header secret against a stored SHA-256 hex digest. */
export function verifyAutomationWebhookSecret(
  candidate: string | null | undefined,
  storedHash: string | null | undefined,
): boolean {
  if (!candidate || !storedHash) return false;
  const candidateHash = hashAutomationWebhookSecret(candidate);
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function parseGraph(raw: unknown): WorkflowGraph {
  const parsed = WorkflowGraphSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_GRAPH;
}

function toJsonInput(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

export function toAutomationWorkflowDto(row: AutomationWorkflowRow): AutomationWorkflow {
  const triggerKinds = row.triggerKinds.filter((k): k is WorkflowTriggerKind =>
    TRIGGER_KIND_SET.has(k),
  );
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    description: row.description,
    folder: row.folder,
    defaultBotId: row.defaultBotId,
    active: row.active,
    graph: parseGraph(row.graph),
    version: row.version,
    crons: row.crons,
    timezone: row.timezone,
    nextRunAt: row.nextRunAt ? row.nextRunAt.toISOString() : null,
    triggerKinds,
    webhookConfigured: Boolean(row.webhookSecretHash),
    createdByUserId: row.createdByUserId,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toAutomationStepRunDto(row: AutomationStepRunRow): AutomationStepRun {
  const nodeKind: WorkflowNodeKind = NODE_KIND_SET.has(row.nodeKind)
    ? (row.nodeKind as WorkflowNodeKind)
    : "agent";
  const status: AutomationStepStatus = STEP_STATUS_SET.has(row.status)
    ? (row.status as AutomationStepStatus)
    : "pending";
  const branchTaken: WorkflowEdgeBranch | null =
    row.branchTaken && BRANCH_SET.has(row.branchTaken)
      ? (row.branchTaken as WorkflowEdgeBranch)
      : null;
  const artifacts: Array<Record<string, unknown>> = Array.isArray(row.artifacts)
    ? row.artifacts.flatMap((item) =>
        item && typeof item === "object" && !Array.isArray(item)
          ? [item as Record<string, unknown>]
          : [],
      )
    : [];
  return {
    id: row.id,
    runId: row.runId,
    nodeId: row.nodeId,
    nodeKind,
    status,
    input: row.input ?? null,
    output: row.output ?? null,
    artifacts,
    branchTaken,
    durationMs: row.durationMs,
    costMicros: row.costMicros,
    error: row.error,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export function toAutomationRunDto(
  row: AutomationRunRow & { steps?: AutomationStepRunRow[] },
): AutomationRun {
  const status: AutomationRunStatus = RUN_STATUS_SET.has(row.status)
    ? (row.status as AutomationRunStatus)
    : "queued";
  const triggerType: WorkflowTriggerKind = TRIGGER_KIND_SET.has(row.triggerType)
    ? (row.triggerType as WorkflowTriggerKind)
    : "manual";
  return {
    id: row.id,
    spaceId: row.spaceId,
    workflowId: row.workflowId,
    triggerNodeId: row.triggerNodeId,
    triggerType,
    startedFromNodeId: row.startedFromNodeId,
    status,
    approvalId: row.approvalId,
    totalCostMicros: row.totalCostMicros,
    error: row.error,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    ...(row.steps ? { steps: row.steps.map(toAutomationStepRunDto) } : {}),
  };
}

export function toCustomSignalDto(row: CustomSignalRow): CustomSignalDefinition {
  const sources = row.sources.filter((s): s is CustomSignalSourceKind => CUSTOM_SOURCE_SET.has(s));
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    description: row.description,
    sources: sources.length > 0 ? sources : ["open_web"],
    keywords: row.keywords,
    rubricPrompt: row.rubricPrompt,
    watchUrl: row.watchUrl,
    scheduleCron: row.scheduleCron,
    timezone: row.timezone,
    active: row.active,
    workflowId: row.workflowId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAutomationWorkflows(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
): Promise<AutomationWorkflow[]> {
  const rows = await prisma.automationWorkflow.findMany({
    where: { spaceId },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  return rows.map(toAutomationWorkflowDto);
}

export async function getAutomationWorkflow(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  id: string,
): Promise<AutomationWorkflow | null> {
  const row = await prisma.automationWorkflow.findFirst({
    where: { id, spaceId },
  });
  return row ? toAutomationWorkflowDto(row) : null;
}

export async function createAutomationWorkflow(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  input: CreateAutomationWorkflowInput,
  actor: { userId?: string | null } = {},
  now: Date = new Date(),
): Promise<AutomationWorkflow> {
  const graph = input.graph ?? DEFAULT_GRAPH;
  const timezone = validTimezoneOrUtc(input.timezone ?? "America/Sao_Paulo");
  const validation = validateWorkflowGraph(graph, timezone);
  if (!validation.ok) {
    throw new Error(validation.issues.map((i) => i.message).join(" "));
  }
  const active = input.active ?? false;
  const meta = extractWorkflowTriggerMetadata(graph, timezone, now, active);
  const created = await prisma.automationWorkflow.create({
    data: {
      spaceId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      folder: input.folder?.trim() || null,
      defaultBotId: input.defaultBotId ?? null,
      active,
      graph: toJsonInput(graph),
      version: 1,
      crons: meta.crons,
      timezone,
      nextRunAt: meta.nextRunAt,
      triggerKinds: meta.triggerKinds,
      createdByUserId: actor.userId ?? null,
    },
  });
  return toAutomationWorkflowDto(created);
}

export async function updateAutomationWorkflow(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  input: UpdateAutomationWorkflowInput,
  now: Date = new Date(),
): Promise<AutomationWorkflow | null> {
  const existing = await prisma.automationWorkflow.findFirst({
    where: { id: input.id, spaceId },
  });
  if (!existing) return null;

  const nextGraph = input.graph ?? parseGraph(existing.graph);
  const nextTimezone = validTimezoneOrUtc(input.timezone ?? existing.timezone);
  const nextActive = input.active ?? existing.active;

  const validation = validateWorkflowGraph(nextGraph, nextTimezone);
  if (!validation.ok) {
    throw new Error(validation.issues.map((i) => i.message).join(" "));
  }
  const meta = extractWorkflowTriggerMetadata(nextGraph, nextTimezone, now, nextActive);

  const updated = await prisma.automationWorkflow.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined
        ? { description: input.description?.trim() || null }
        : {}),
      ...(input.folder !== undefined ? { folder: input.folder?.trim() || null } : {}),
      ...(input.defaultBotId !== undefined ? { defaultBotId: input.defaultBotId } : {}),
      active: nextActive,
      graph: toJsonInput(nextGraph),
      version: input.graph ? existing.version + 1 : existing.version,
      crons: meta.crons,
      timezone: nextTimezone,
      nextRunAt: meta.nextRunAt,
      triggerKinds: meta.triggerKinds,
    },
  });
  return toAutomationWorkflowDto(updated);
}

export async function deleteAutomationWorkflow(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  id: string,
): Promise<boolean> {
  const res = await prisma.automationWorkflow.deleteMany({
    where: { id, spaceId },
  });
  return res.count > 0;
}

export async function duplicateAutomationWorkflow(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  id: string,
  options: { name?: string; userId?: string | null } = {},
  now: Date = new Date(),
): Promise<AutomationWorkflow | null> {
  const existing = await prisma.automationWorkflow.findFirst({
    where: { id, spaceId },
  });
  if (!existing) return null;

  const graph = parseGraph(existing.graph);
  const meta = extractWorkflowTriggerMetadata(graph, existing.timezone, now, false);
  const created = await prisma.automationWorkflow.create({
    data: {
      spaceId,
      name: options.name?.trim() || `${existing.name} (cópia)`,
      description: existing.description,
      folder: existing.folder,
      defaultBotId: existing.defaultBotId,
      active: false,
      graph: toJsonInput(graph),
      version: 1,
      crons: meta.crons,
      timezone: existing.timezone,
      nextRunAt: null,
      triggerKinds: meta.triggerKinds,
      createdByUserId: options.userId ?? null,
    },
  });
  return toAutomationWorkflowDto(created);
}

export async function rotateAutomationWebhookSecret(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  id: string,
): Promise<{ id: string; webhookSecret: string } | null> {
  const existing = await prisma.automationWorkflow.findFirst({
    where: { id, spaceId },
    select: { id: true },
  });
  if (!existing) return null;
  const webhookSecret = `awh_${randomBytes(24).toString("hex")}`;
  await prisma.automationWorkflow.update({
    where: { id: existing.id },
    data: { webhookSecretHash: hashAutomationWebhookSecret(webhookSecret) },
  });
  return { id: existing.id, webhookSecret };
}

export async function createAutomationRun(
  prisma: Pick<PrismaClient, "automationRun" | "automationWorkflow">,
  input: {
    spaceId: string;
    workflowId: string;
    triggerNodeId?: string | null;
    triggerType: WorkflowTriggerKind;
    triggerPayload?: Record<string, unknown> | null;
    startedFromNodeId?: string | null;
    leaseOwner?: string | null;
    leaseDurationMs?: number;
  },
  now: Date = new Date(),
): Promise<AutomationRun> {
  const leaseUntil =
    input.leaseOwner && input.leaseDurationMs
      ? new Date(now.getTime() + input.leaseDurationMs)
      : null;

  const created = await prisma.automationRun.create({
    data: {
      spaceId: input.spaceId,
      workflowId: input.workflowId,
      triggerNodeId: input.triggerNodeId ?? null,
      triggerType: input.triggerType,
      triggerPayload: input.triggerPayload ? toJsonInput(input.triggerPayload) : undefined,
      startedFromNodeId: input.startedFromNodeId ?? null,
      status: "queued",
      leaseOwner: input.leaseOwner ?? null,
      leaseUntil,
    },
  });
  await prisma.automationWorkflow
    .updateMany({
      where: { id: input.workflowId, spaceId: input.spaceId },
      data: { lastRunAt: now },
    })
    .catch(() => undefined);

  return toAutomationRunDto({ ...created, steps: [] });
}

export async function getAutomationRun(
  prisma: Pick<PrismaClient, "automationRun">,
  spaceId: string,
  runId: string,
): Promise<AutomationRun | null> {
  const row = await prisma.automationRun.findFirst({
    where: { id: runId, spaceId },
    include: { steps: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  return row ? toAutomationRunDto(row) : null;
}

export async function listAutomationRuns(
  prisma: Pick<PrismaClient, "automationRun">,
  spaceId: string,
  options: { workflowId?: string; limit?: number } = {},
): Promise<AutomationRun[]> {
  const rows = await prisma.automationRun.findMany({
    where: {
      spaceId,
      ...(options.workflowId ? { workflowId: options.workflowId } : {}),
    },
    include: { steps: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(100, Math.max(1, options.limit ?? 30)),
  });
  return rows.map(toAutomationRunDto);
}

export async function updateAutomationRunStatus(
  prisma: Pick<PrismaClient, "automationRun">,
  spaceId: string,
  runId: string,
  patch: {
    status: AutomationRunStatus;
    approvalId?: string | null;
    totalCostMicros?: number;
    error?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
    clearLease?: boolean;
  },
): Promise<void> {
  await prisma.automationRun.updateMany({
    where: { id: runId, spaceId },
    data: {
      status: patch.status,
      ...(patch.approvalId !== undefined ? { approvalId: patch.approvalId } : {}),
      ...(patch.totalCostMicros !== undefined ? { totalCostMicros: patch.totalCostMicros } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
      ...(patch.startedAt !== undefined ? { startedAt: patch.startedAt } : {}),
      ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt } : {}),
      ...(patch.clearLease ? { leaseOwner: null, leaseUntil: null } : {}),
    },
  });
}

export async function upsertAutomationStepRun(
  prisma: Pick<PrismaClient, "automationStepRun">,
  input: {
    spaceId: string;
    runId: string;
    nodeId: string;
    nodeKind: WorkflowNodeKind;
    status: AutomationStepStatus;
    input?: unknown;
    output?: unknown;
    artifacts?: Array<Record<string, unknown>>;
    branchTaken?: WorkflowEdgeBranch | null;
    durationMs?: number | null;
    costMicros?: number;
    error?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
  },
): Promise<AutomationStepRun> {
  const row = await prisma.automationStepRun.upsert({
    where: { runId_nodeId: { runId: input.runId, nodeId: input.nodeId } },
    create: {
      spaceId: input.spaceId,
      runId: input.runId,
      nodeId: input.nodeId,
      nodeKind: input.nodeKind,
      status: input.status,
      ...(input.input !== undefined ? { input: toJsonInput(input.input) } : {}),
      ...(input.output !== undefined ? { output: toJsonInput(input.output) } : {}),
      artifacts: toJsonInput(input.artifacts ?? []),
      branchTaken: input.branchTaken ?? null,
      durationMs: input.durationMs ?? null,
      costMicros: input.costMicros ?? 0,
      error: input.error ?? null,
      startedAt: input.startedAt ?? null,
      finishedAt: input.finishedAt ?? null,
    },
    update: {
      status: input.status,
      ...(input.input !== undefined ? { input: toJsonInput(input.input) } : {}),
      ...(input.output !== undefined ? { output: toJsonInput(input.output) } : {}),
      ...(input.artifacts !== undefined ? { artifacts: toJsonInput(input.artifacts) } : {}),
      ...(input.branchTaken !== undefined ? { branchTaken: input.branchTaken } : {}),
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(input.costMicros !== undefined ? { costMicros: input.costMicros } : {}),
      ...(input.error !== undefined ? { error: input.error } : {}),
      ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
      ...(input.finishedAt !== undefined ? { finishedAt: input.finishedAt } : {}),
    },
  });
  return toAutomationStepRunDto(row);
}

/**
 * Loads the most recent completed output per node for a workflow so single-step runs
 * (`Executar etapa ▶`) can reuse cached upstream outputs cleanly.
 */
export async function getLatestCompletedStepOutputs(
  prisma: Pick<PrismaClient, "automationStepRun">,
  spaceId: string,
  workflowId: string,
): Promise<Map<string, unknown>> {
  const rows = await prisma.automationStepRun.findMany({
    where: {
      spaceId,
      status: "completed",
      run: { workflowId, spaceId },
    },
    orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
    select: { nodeId: true, output: true },
    take: 200,
  });
  const latest = new Map<string, unknown>();
  for (const row of rows) {
    if (!latest.has(row.nodeId)) latest.set(row.nodeId, row.output ?? null);
  }
  return latest;
}

export async function findActiveWorkflowsByTriggerKind(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  spaceId: string,
  triggerKind: WorkflowTriggerKind,
): Promise<AutomationWorkflow[]> {
  const rows = await prisma.automationWorkflow.findMany({
    where: {
      spaceId,
      active: true,
      triggerKinds: { has: triggerKind },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 100,
  });
  return rows.map(toAutomationWorkflowDto);
}

/**
 * Atomically claims active scheduled workflows whose `nextRunAt <= now` across multiple worker instances.
 * Uses an optimistic compare-and-swap on `nextRunAt` so two instances polling simultaneously never double-fire
 * the same scheduled occurrence, immediately advances `nextRunAt`, and creates a leased `AutomationRun`.
 */
export async function claimDueAutomationWorkflows(
  prisma: Pick<PrismaClient, "automationWorkflow" | "automationRun">,
  options: {
    workerId: string;
    now?: Date;
    limit?: number;
    leaseDurationMs?: number;
  },
): Promise<Array<{ workflow: AutomationWorkflow; run: AutomationRun }>> {
  const now = options.now ?? new Date();
  const limit = Math.min(50, Math.max(1, options.limit ?? 10));
  const leaseDurationMs = options.leaseDurationMs ?? 5 * 60 * 1000;

  const candidates = await prisma.automationWorkflow.findMany({
    where: {
      active: true,
      nextRunAt: { lte: now },
    },
    orderBy: [{ nextRunAt: "asc" }, { id: "asc" }],
    take: limit,
  });

  const claimed: Array<{ workflow: AutomationWorkflow; run: AutomationRun }> = [];
  for (const row of candidates) {
    if (!row.nextRunAt) continue;
    const graph = parseGraph(row.graph);
    const meta = extractWorkflowTriggerMetadata(graph, row.timezone, now, true);
    const nextFire =
      meta.nextRunAt && meta.nextRunAt.getTime() > now.getTime() ? meta.nextRunAt : null;

    const updated = await prisma.automationWorkflow.updateMany({
      where: {
        id: row.id,
        spaceId: row.spaceId,
        active: true,
        nextRunAt: row.nextRunAt,
      },
      data: {
        nextRunAt: nextFire,
        lastRunAt: now,
      },
    });
    if (updated.count !== 1) continue;

    const scheduleNode = graph.nodes.find(
      (n) => n.kind === "trigger" && n.config.triggerKind === "schedule",
    );
    const run = await createAutomationRun(
      prisma,
      {
        spaceId: row.spaceId,
        workflowId: row.id,
        triggerNodeId: scheduleNode?.id ?? null,
        triggerType: "schedule",
        triggerPayload: {
          scheduledFor: row.nextRunAt.toISOString(),
          firedAt: now.toISOString(),
        },
        leaseOwner: options.workerId,
        leaseDurationMs,
      },
      now,
    );
    claimed.push({
      workflow: toAutomationWorkflowDto({
        ...row,
        nextRunAt: nextFire,
        lastRunAt: now,
      }),
      run,
    });
  }
  return claimed;
}

/** Lists all automation runs paused at an approval node for the Approvals inbox and Canvas banner. */
export async function listWaitingApprovalAutomationRuns(
  prisma: Pick<PrismaClient, "automationRun">,
  spaceId: string,
): Promise<AutomationPendingApproval[]> {
  const rows = await prisma.automationRun.findMany({
    where: { spaceId, status: "waiting_approval" },
    include: {
      workflow: { select: { name: true } },
      steps: {
        where: { status: "waiting_approval" },
        orderBy: [{ createdAt: "desc" }],
        take: 1,
      },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 100,
  });

  return rows.map((row) => {
    const waitingStep =
      row.steps.find((step) => step.status === "waiting_approval") ?? row.steps[0];
    const outputObj =
      waitingStep?.output &&
      typeof waitingStep.output === "object" &&
      !Array.isArray(waitingStep.output)
        ? (waitingStep.output as Record<string, unknown>)
        : null;
    const question =
      typeof outputObj?.question === "string" && outputObj.question.trim()
        ? outputObj.question
        : "Aprovar continuação desta automação?";
    return {
      runId: row.id,
      workflowId: row.workflowId,
      workflowName: row.workflow?.name ?? "Automação",
      nodeId: waitingStep?.nodeId ?? "approval",
      approvalId: row.approvalId,
      question,
      createdAt: (waitingStep?.startedAt ?? row.createdAt).toISOString(),
    };
  });
}

/**
 * Atomically transitions a paused `waiting_approval` run into `running` with a lease so concurrent
 * approval clicks or API instances can never double-resume the same run.
 */
export async function claimAutomationRunForResume(
  prisma: Pick<PrismaClient, "automationRun">,
  spaceId: string,
  runId: string,
  options: { leaseOwner: string; leaseDurationMs?: number; now?: Date },
): Promise<boolean> {
  const now = options.now ?? new Date();
  const leaseUntil = new Date(now.getTime() + (options.leaseDurationMs ?? 5 * 60 * 1000));
  const res = await prisma.automationRun.updateMany({
    where: { id: runId, spaceId, status: "waiting_approval" },
    data: {
      status: "running",
      leaseOwner: options.leaseOwner,
      leaseUntil,
    },
  });
  return res.count === 1;
}

/** System-side lookup for public webhook invocation; verifies active status and exposes hash for timing-safe check. */
export async function getAutomationWorkflowForWebhook(
  prisma: Pick<PrismaClient, "automationWorkflow">,
  id: string,
): Promise<{ workflow: AutomationWorkflow; webhookSecretHash: string | null } | null> {
  const row = await prisma.automationWorkflow.findUnique({ where: { id } });
  if (!row?.active) return null;
  return {
    workflow: toAutomationWorkflowDto(row),
    webhookSecretHash: row.webhookSecretHash,
  };
}

export async function listCustomSignals(
  prisma: Pick<PrismaClient, "customSignalDefinition">,
  spaceId: string,
): Promise<CustomSignalDefinition[]> {
  const rows = await prisma.customSignalDefinition.findMany({
    where: { spaceId },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  return rows.map(toCustomSignalDto);
}

export async function createCustomSignal(
  prisma: Pick<PrismaClient, "customSignalDefinition">,
  spaceId: string,
  input: CreateCustomSignalInput,
  actor: { userId?: string | null } = {},
): Promise<CustomSignalDefinition> {
  const created = await prisma.customSignalDefinition.create({
    data: {
      spaceId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      sources: input.sources,
      keywords: input.keywords,
      rubricPrompt: input.rubricPrompt.trim(),
      watchUrl: input.watchUrl?.trim() || null,
      scheduleCron: input.scheduleCron?.trim() || null,
      timezone: validTimezoneOrUtc(input.timezone ?? "America/Sao_Paulo"),
      active: input.active ?? true,
      workflowId: input.workflowId ?? null,
      createdByUserId: actor.userId ?? null,
    },
  });
  return toCustomSignalDto(created);
}

export async function updateCustomSignal(
  prisma: Pick<PrismaClient, "customSignalDefinition">,
  spaceId: string,
  input: UpdateCustomSignalInput,
): Promise<CustomSignalDefinition | null> {
  const existing = await prisma.customSignalDefinition.findFirst({
    where: { id: input.id, spaceId },
    select: { id: true },
  });
  if (!existing) return null;

  const updated = await prisma.customSignalDefinition.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined
        ? { description: input.description?.trim() || null }
        : {}),
      ...(input.sources !== undefined ? { sources: input.sources } : {}),
      ...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
      ...(input.rubricPrompt !== undefined ? { rubricPrompt: input.rubricPrompt.trim() } : {}),
      ...(input.watchUrl !== undefined ? { watchUrl: input.watchUrl?.trim() || null } : {}),
      ...(input.scheduleCron !== undefined
        ? { scheduleCron: input.scheduleCron?.trim() || null }
        : {}),
      ...(input.timezone !== undefined ? { timezone: validTimezoneOrUtc(input.timezone) } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.workflowId !== undefined ? { workflowId: input.workflowId } : {}),
    },
  });
  return toCustomSignalDto(updated);
}

export async function deleteCustomSignal(
  prisma: Pick<PrismaClient, "customSignalDefinition">,
  spaceId: string,
  id: string,
): Promise<boolean> {
  const res = await prisma.customSignalDefinition.deleteMany({
    where: { id, spaceId },
  });
  return res.count > 0;
}
