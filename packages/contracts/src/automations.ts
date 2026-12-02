import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/** Maximum executable steps allowed inside a single visual automation workflow. */
export const MAX_WORKFLOW_EXECUTABLE_NODES = 40;
/** Maximum total nodes (executable + annotations) in a workflow canvas. */
export const MAX_WORKFLOW_TOTAL_NODES = 120;
/** Maximum directed edges in a workflow canvas. */
export const MAX_WORKFLOW_EDGES = 250;

export const WORKFLOW_EXECUTABLE_NODE_KINDS = [
  "trigger",
  "agent",
  "llm",
  "condition",
  "approval",
  "voice",
  "account_action",
  "output",
  "media",
] as const;

export const WORKFLOW_ANNOTATION_NODE_KINDS = ["note", "shape", "text"] as const;

export const WORKFLOW_NODE_KINDS = [
  ...WORKFLOW_EXECUTABLE_NODE_KINDS,
  ...WORKFLOW_ANNOTATION_NODE_KINDS,
] as const;
export const WorkflowNodeKindSchema = z.enum(WORKFLOW_NODE_KINDS);
export type WorkflowNodeKind = z.infer<typeof WorkflowNodeKindSchema>;

export const WORKFLOW_PORT_TYPES = ["text", "audio", "image", "file"] as const;
export const WorkflowPortTypeSchema = z.enum(WORKFLOW_PORT_TYPES);
export type WorkflowPortType = z.infer<typeof WorkflowPortTypeSchema>;

export const WORKFLOW_EDGE_BRANCHES = ["yes", "no", "approved", "rejected"] as const;
export const WorkflowEdgeBranchSchema = z.enum(WORKFLOW_EDGE_BRANCHES);
export type WorkflowEdgeBranch = z.infer<typeof WorkflowEdgeBranchSchema>;

export const WORKFLOW_TRIGGER_KINDS = [
  "manual",
  "schedule",
  "signal",
  "whatsapp",
  "email",
  "funnel_event",
  "webhook",
] as const;
export const WorkflowTriggerKindSchema = z.enum(WORKFLOW_TRIGGER_KINDS);
export type WorkflowTriggerKind = z.infer<typeof WorkflowTriggerKindSchema>;

export const WORKFLOW_OUTPUT_TARGETS = [
  "whatsapp",
  "email",
  "notify",
  "bot_chat",
  "webhook_http",
] as const;
export const WorkflowOutputTargetSchema = z.enum(WORKFLOW_OUTPUT_TARGETS);
export type WorkflowOutputTarget = z.infer<typeof WorkflowOutputTargetSchema>;

export const WORKFLOW_VOICE_OPERATIONS = ["stt", "tts"] as const;
export const WorkflowVoiceOperationSchema = z.enum(WORKFLOW_VOICE_OPERATIONS);
export type WorkflowVoiceOperation = z.infer<typeof WorkflowVoiceOperationSchema>;

export const WORKFLOW_ACCOUNT_ACTIONS = [
  "move_stage",
  "add_signal",
  "add_note",
  "start_sequence",
] as const;
export const WorkflowAccountActionSchema = z.enum(WORKFLOW_ACCOUNT_ACTIONS);
export type WorkflowAccountAction = z.infer<typeof WorkflowAccountActionSchema>;

export const WORKFLOW_CONDITION_MODES = ["llm", "deterministic"] as const;
export const WorkflowConditionModeSchema = z.enum(WORKFLOW_CONDITION_MODES);
export type WorkflowConditionMode = z.infer<typeof WorkflowConditionModeSchema>;

export const WORKFLOW_DETERMINISTIC_OPERATORS = [
  "contains",
  "not_contains",
  "equals",
  "not_equals",
  "gt",
  "gte",
  "lt",
  "lte",
  "matches_regex",
  "is_empty",
  "is_not_empty",
  "has_audio",
] as const;
export const WorkflowDeterministicOperatorSchema = z.enum(WORKFLOW_DETERMINISTIC_OPERATORS);
export type WorkflowDeterministicOperator = z.infer<typeof WorkflowDeterministicOperatorSchema>;

export const WorkflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  kind: WorkflowNodeKindSchema,
  label: z.string().trim().max(120).optional(),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive().max(2000).optional(),
  height: z.number().finite().positive().max(2000).optional(),
  locked: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
});
export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;

export const WorkflowEdgeSchema = z.object({
  id: z.string().trim().min(1).max(120),
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  portType: WorkflowPortTypeSchema.default("text"),
  branch: WorkflowEdgeBranchSchema.nullable().optional(),
  label: z.string().trim().max(40).optional(),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdgeSchema>;

export const WorkflowViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().min(0.2).max(2.5),
});
export type WorkflowViewport = z.infer<typeof WorkflowViewportSchema>;

export const WorkflowGraphSchema = z.object({
  version: z.literal(1).default(1),
  nodes: z.array(WorkflowNodeSchema).max(MAX_WORKFLOW_TOTAL_NODES),
  edges: z.array(WorkflowEdgeSchema).max(MAX_WORKFLOW_EDGES),
  viewport: WorkflowViewportSchema.optional(),
});
export type WorkflowGraph = z.infer<typeof WorkflowGraphSchema>;

export const AUTOMATION_RUN_STATUSES = [
  "queued",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "cancelled",
] as const;
export const AutomationRunStatusSchema = z.enum(AUTOMATION_RUN_STATUSES);
export type AutomationRunStatus = z.infer<typeof AutomationRunStatusSchema>;

export const AUTOMATION_STEP_STATUSES = [
  "pending",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "skipped",
] as const;
export const AutomationStepStatusSchema = z.enum(AUTOMATION_STEP_STATUSES);
export type AutomationStepStatus = z.infer<typeof AutomationStepStatusSchema>;

export const AutomationWorkflowSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable(),
  folder: z.string().trim().max(80).nullable(),
  defaultBotId: Id.nullable(),
  active: z.boolean(),
  graph: WorkflowGraphSchema,
  version: z.number().int().positive(),
  crons: z.array(z.string()),
  timezone: z.string(),
  nextRunAt: IsoDate.nullable(),
  triggerKinds: z.array(WorkflowTriggerKindSchema),
  webhookConfigured: z.boolean(),
  createdByUserId: Id.nullable(),
  lastRunAt: IsoDate.nullable(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type AutomationWorkflow = z.infer<typeof AutomationWorkflowSchema>;

export const CreateAutomationWorkflowInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  folder: z.string().trim().max(80).nullable().optional(),
  defaultBotId: Id.nullable().optional(),
  active: z.boolean().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  graph: WorkflowGraphSchema.optional(),
});
export type CreateAutomationWorkflowInput = z.infer<typeof CreateAutomationWorkflowInput>;

export const UpdateAutomationWorkflowInput = z.object({
  id: Id,
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  folder: z.string().trim().max(80).nullable().optional(),
  defaultBotId: Id.nullable().optional(),
  active: z.boolean().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  graph: WorkflowGraphSchema.optional(),
});
export type UpdateAutomationWorkflowInput = z.infer<typeof UpdateAutomationWorkflowInput>;

export const AutomationStepRunSchema = z.object({
  id: Id,
  runId: Id,
  nodeId: z.string(),
  nodeKind: WorkflowNodeKindSchema,
  status: AutomationStepStatusSchema,
  input: z.unknown().nullable(),
  output: z.unknown().nullable(),
  artifacts: z.array(z.record(z.string(), z.unknown())).default([]),
  branchTaken: WorkflowEdgeBranchSchema.nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  costMicros: z.number().int().nonnegative(),
  error: z.string().nullable(),
  startedAt: IsoDate.nullable(),
  finishedAt: IsoDate.nullable(),
});
export type AutomationStepRun = z.infer<typeof AutomationStepRunSchema>;

export const AutomationRunSchema = z.object({
  id: Id,
  spaceId: Id,
  workflowId: Id,
  triggerNodeId: z.string().nullable(),
  triggerType: WorkflowTriggerKindSchema,
  startedFromNodeId: z.string().nullable(),
  status: AutomationRunStatusSchema,
  approvalId: Id.nullable(),
  totalCostMicros: z.number().int().nonnegative(),
  error: z.string().nullable(),
  startedAt: IsoDate.nullable(),
  finishedAt: IsoDate.nullable(),
  createdAt: IsoDate,
  steps: z.array(AutomationStepRunSchema).optional(),
});
export type AutomationRun = z.infer<typeof AutomationRunSchema>;

export const TriggerAutomationRunInput = z.object({
  workflowId: Id,
  triggerNodeId: z.string().trim().min(1).max(80).optional(),
  fromNodeId: z.string().trim().min(1).max(80).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});
export type TriggerAutomationRunInput = z.infer<typeof TriggerAutomationRunInput>;

export const ListAutomationRunsInput = z.object({
  workflowId: Id.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListAutomationRunsInput = z.infer<typeof ListAutomationRunsInput>;

export const AutomationPendingApprovalSchema = z.object({
  runId: Id,
  workflowId: Id,
  workflowName: z.string(),
  nodeId: z.string(),
  approvalId: Id.nullable(),
  question: z.string(),
  createdAt: IsoDate,
});
export type AutomationPendingApproval = z.infer<typeof AutomationPendingApprovalSchema>;

export const ResolveAutomationApprovalInput = z.object({
  runId: Id,
  decision: z.enum(["approved", "rejected"]),
});
export type ResolveAutomationApprovalInput = z.infer<typeof ResolveAutomationApprovalInput>;

export const AutomationRunEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("run_started"),
    runId: Id,
    workflowId: Id,
    totalSteps: z.number().int().nonnegative(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("step_started"),
    runId: Id,
    nodeId: z.string(),
    nodeKind: WorkflowNodeKindSchema,
    stepIndex: z.number().int().positive(),
    totalSteps: z.number().int().positive(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("step_delta"),
    runId: Id,
    nodeId: z.string(),
    textDelta: z.string(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("step_completed"),
    runId: Id,
    nodeId: z.string(),
    output: z.unknown().nullable(),
    branchTaken: WorkflowEdgeBranchSchema.nullable(),
    durationMs: z.number().int().nonnegative(),
    costMicros: z.number().int().nonnegative(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("step_skipped"),
    runId: Id,
    nodeId: z.string(),
    reason: z.string(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("step_failed"),
    runId: Id,
    nodeId: z.string(),
    error: z.string(),
    durationMs: z.number().int().nonnegative(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("run_waiting_approval"),
    runId: Id,
    nodeId: z.string(),
    approvalId: Id.nullable(),
    at: IsoDate,
  }),
  z.object({
    type: z.literal("run_completed"),
    runId: Id,
    status: AutomationRunStatusSchema,
    totalCostMicros: z.number().int().nonnegative(),
    error: z.string().nullable(),
    at: IsoDate,
  }),
]);
export type AutomationRunEvent = z.infer<typeof AutomationRunEventSchema>;

export const CUSTOM_SIGNAL_SOURCE_KINDS = [
  "open_web",
  "pncp",
  "bndes",
  "page_watch",
  "webhook",
] as const;
export const CustomSignalSourceKindSchema = z.enum(CUSTOM_SIGNAL_SOURCE_KINDS);
export type CustomSignalSourceKind = z.infer<typeof CustomSignalSourceKindSchema>;

export const CustomSignalDefinitionSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable(),
  sources: z.array(CustomSignalSourceKindSchema).min(1),
  keywords: z.array(z.string().trim().min(1).max(120)).max(25),
  rubricPrompt: z.string().trim().max(1500),
  watchUrl: z.string().trim().max(500).nullable(),
  scheduleCron: z.string().trim().max(80).nullable(),
  timezone: z.string(),
  active: z.boolean(),
  workflowId: Id.nullable(),
  createdByUserId: Id.nullable(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type CustomSignalDefinition = z.infer<typeof CustomSignalDefinitionSchema>;

export const CreateCustomSignalInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  sources: z.array(CustomSignalSourceKindSchema).min(1).max(5),
  keywords: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
  rubricPrompt: z.string().trim().max(1500).default(""),
  watchUrl: z.string().trim().max(500).nullable().optional(),
  scheduleCron: z.string().trim().max(80).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  workflowId: Id.nullable().optional(),
});
export type CreateCustomSignalInput = z.infer<typeof CreateCustomSignalInput>;

export const UpdateCustomSignalInput = z.object({
  id: Id,
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  sources: z.array(CustomSignalSourceKindSchema).min(1).max(5).optional(),
  keywords: z.array(z.string().trim().min(1).max(120)).max(25).optional(),
  rubricPrompt: z.string().trim().max(1500).optional(),
  watchUrl: z.string().trim().max(500).nullable().optional(),
  scheduleCron: z.string().trim().max(80).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  workflowId: Id.nullable().optional(),
});
export type UpdateCustomSignalInput = z.infer<typeof UpdateCustomSignalInput>;
