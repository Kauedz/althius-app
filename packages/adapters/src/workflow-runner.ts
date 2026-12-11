import type {
  AutomationRunEvent,
  AutomationRunStatus,
  WorkflowDeterministicOperator,
  WorkflowEdge,
  WorkflowEdgeBranch,
  WorkflowGraph,
  WorkflowNode,
  WorkflowTriggerKind,
} from "@althius/contracts";
import { WORKFLOW_DETERMINISTIC_OPERATORS } from "@althius/contracts";
import {
  computeWorkflowExecutionPlan,
  evaluateDeterministicCondition,
  interpolateWorkflowTemplate,
} from "@althius/core";
import type { PrismaClient } from "@althius/db";
import {
  getLatestCompletedStepOutputs,
  updateAutomationRunStatus,
  upsertAutomationStepRun,
} from "@althius/db";
import { fetchSafeHttpRequest } from "./web-ssrf.js";

const DETERMINISTIC_OP_SET: ReadonlySet<string> = new Set(WORKFLOW_DETERMINISTIC_OPERATORS);

export type WorkflowStepOutput = {
  text?: string;
  json?: unknown;
  audio?: { url?: string; mimeType?: string; durationMs?: number | null; base64?: string };
  artifacts?: Array<Record<string, unknown>>;
  costMicros?: number;
};

export type WorkflowRunHandlers = {
  runAgentStep?: (input: {
    spaceId: string;
    runId: string;
    nodeId: string;
    botId: string;
    task: string;
    modelProvider?: string;
    modelId?: string;
    thinkingLevel?: string;
    upstream: Record<string, unknown>;
    signal?: AbortSignal;
    onDelta?: (delta: string) => void;
  }) => Promise<WorkflowStepOutput>;
  runLlmStep?: (input: {
    spaceId: string;
    runId: string;
    nodeId: string;
    prompt: string;
    system?: string;
    provider?: string;
    model?: string;
    effort?: string;
    upstream: Record<string, unknown>;
    signal?: AbortSignal;
    onDelta?: (delta: string) => void;
  }) => Promise<WorkflowStepOutput>;
  evaluateConditionWithLlm?: (input: {
    spaceId: string;
    rule: string;
    upstream: unknown;
    provider?: string;
    model?: string;
    effort?: string;
    signal?: AbortSignal;
  }) => Promise<{ passed: boolean; reason?: string; costMicros?: number }>;
  requestApproval?: (input: {
    spaceId: string;
    workflowId: string;
    runId: string;
    nodeId: string;
    question: string;
    upstream: Record<string, unknown>;
  }) => Promise<{ approvalId: string | null }>;
  runVoiceStep?: (input: {
    spaceId: string;
    operation: "stt" | "tts";
    text?: string;
    audio?: { url?: string; mimeType?: string; base64?: string };
    voiceId?: string;
    signal?: AbortSignal;
  }) => Promise<WorkflowStepOutput>;
  runAccountAction?: (input: {
    spaceId: string;
    action: string;
    config: Record<string, unknown>;
    upstream: Record<string, unknown>;
  }) => Promise<WorkflowStepOutput>;
  deliverOutput?: (input: {
    spaceId: string;
    target: string;
    title: string;
    message: string;
    config: Record<string, unknown>;
    upstream: Record<string, unknown>;
    signal?: AbortSignal;
    /**
     * True when an approval on this output's path approved exactly this message. External sends (WhatsApp,
     * e-mail, webhook) only go out then; otherwise the message is prepared and nothing is sent.
     */
    approved?: boolean;
  }) => Promise<WorkflowStepOutput>;
  /** Override HTTP requester for offline deterministic tests (defaults to SSRF-safe `fetchSafeHttpRequest`). */
  safeHttpRequest?: typeof fetchSafeHttpRequest;
};

export type ExecuteWorkflowRunInput = {
  prisma?: Pick<PrismaClient, "automationRun" | "automationStepRun">;
  spaceId: string;
  workflowId: string;
  runId: string;
  graph: WorkflowGraph;
  defaultBotId?: string | null;
  triggerNodeId?: string | null;
  triggerType?: WorkflowTriggerKind;
  triggerPayload?: Record<string, unknown> | null;
  fromNodeId?: string | null;
  /** Optional pre-seeded upstream outputs (used when resuming after approval or in tests). */
  seedOutputs?: Map<string, unknown>;
  /** Optional approval decision when resuming a run that paused on an approval node. */
  approvalResolution?: { nodeId: string; decision: "approved" | "rejected" };
  handlers?: WorkflowRunHandlers;
  signal?: AbortSignal;
  onEvent?: (event: AutomationRunEvent) => void;
  now?: () => Date;
};

export type ExecuteWorkflowRunResult = {
  runId: string;
  status: AutomationRunStatus;
  totalCostMicros: number;
  outputs: Record<string, unknown>;
  skippedNodeIds: string[];
  approvalId: string | null;
  error: string | null;
};

function strConfig(node: WorkflowNode, key: string): string {
  const val = node.config[key];
  return typeof val === "string" ? val : "";
}

function summarizeUpstreamInput(
  incomingEdges: WorkflowEdge[],
  outputs: Map<string, unknown>,
  triggerPayload: Record<string, unknown>,
): { primary: unknown; variables: Record<string, unknown> } {
  const variables: Record<string, unknown> = { trigger: triggerPayload };
  for (const [id, val] of outputs.entries()) {
    variables[id] = val;
  }
  const activeParents = incomingEdges.filter((edge) => outputs.has(edge.from));
  const primary =
    activeParents.length === 1
      ? outputs.get(activeParents[0]!.from)
      : activeParents.length > 1
        ? Object.fromEntries(activeParents.map((edge) => [edge.from, outputs.get(edge.from)]))
        : triggerPayload;
  variables.input = primary;
  return { primary, variables };
}

function edgeMatchesParentBranch(
  edge: WorkflowEdge,
  parentBranch: Map<string, WorkflowEdgeBranch | null>,
): boolean {
  if (!edge.branch) return true;
  const taken = parentBranch.get(edge.from);
  return taken === edge.branch;
}

/**
 * Executes a visual automation DAG in topological order with:
 * - single-step / mid-graph execution reusing cached upstream outputs
 * - conditional (`yes`/`no`) and approval (`approved`/`rejected`) branch skipping
 * - real-time `AutomationRunEvent` emissions for the live canvas
 * - built-in SSRF protection for `webhook_http` outputs
 * - graceful `AbortSignal` cancellation
 */
export async function executeWorkflowRun(
  input: ExecuteWorkflowRunInput,
): Promise<ExecuteWorkflowRunResult> {
  const clock = input.now ?? (() => new Date());
  const emit = (event: AutomationRunEvent) => {
    try {
      input.onEvent?.(event);
    } catch {
      // Never allow UI listener errors to abort backend execution.
    }
  };

  const outputs = new Map<string, unknown>(input.seedOutputs ?? []);
  if (input.fromNodeId && input.prisma && outputs.size === 0) {
    const cached = await getLatestCompletedStepOutputs(
      input.prisma,
      input.spaceId,
      input.workflowId,
    );
    for (const [nodeId, output] of cached.entries()) {
      outputs.set(nodeId, output);
    }
  }

  const plan = computeWorkflowExecutionPlan(input.graph, {
    triggerNodeId: input.triggerNodeId ?? null,
    fromNodeId: input.fromNodeId ?? null,
    completedOutputs: new Set(outputs.keys()),
  });

  const branchTakenByNode = new Map<string, WorkflowEdgeBranch | null>();
  const completedNodeIds = new Set<string>(plan.reusedNodeIds);
  const skippedNodeIds: string[] = [];
  const triggerPayload = input.triggerPayload ?? {};
  const startedAt = clock();
  let totalCostMicros = 0;
  let approvalId: string | null = null;

  if (input.prisma) {
    await updateAutomationRunStatus(input.prisma, input.spaceId, input.runId, {
      status: "running",
      startedAt,
      error: null,
    });
  }

  emit({
    type: "run_started",
    runId: input.runId,
    workflowId: input.workflowId,
    totalSteps: plan.orderedNodeIds.length,
    at: startedAt.toISOString(),
  });

  const handlers = input.handlers ?? {};

  for (let index = 0; index < plan.orderedNodeIds.length; index++) {
    const nodeId = plan.orderedNodeIds[index]!;
    const node = plan.nodeById.get(nodeId);
    if (!node) continue;

    if (input.signal?.aborted) {
      const finishedAt = clock();
      if (input.prisma) {
        await updateAutomationRunStatus(input.prisma, input.spaceId, input.runId, {
          status: "cancelled",
          totalCostMicros,
          error: "Execução interrompida pelo usuário.",
          finishedAt,
          clearLease: true,
        });
      }
      emit({
        type: "run_completed",
        runId: input.runId,
        status: "cancelled",
        totalCostMicros,
        error: "Execução interrompida pelo usuário.",
        at: finishedAt.toISOString(),
      });
      return {
        runId: input.runId,
        status: "cancelled",
        totalCostMicros,
        outputs: Object.fromEntries(outputs),
        skippedNodeIds,
        approvalId,
        error: "Execução interrompida pelo usuário.",
      };
    }

    const incoming = plan.incomingByNode.get(nodeId) ?? [];
    if (incoming.length > 0) {
      const hasActiveIncoming = incoming.some(
        (edge) =>
          completedNodeIds.has(edge.from) && edgeMatchesParentBranch(edge, branchTakenByNode),
      );
      if (!hasActiveIncoming) {
        skippedNodeIds.push(nodeId);
        const skippedAt = clock();
        if (input.prisma) {
          await upsertAutomationStepRun(input.prisma, {
            spaceId: input.spaceId,
            runId: input.runId,
            nodeId,
            nodeKind: node.kind,
            status: "skipped",
            finishedAt: skippedAt,
          });
        }
        emit({
          type: "step_skipped",
          runId: input.runId,
          nodeId,
          reason: "Ramo não selecionado pela condição/aprovação anterior.",
          at: skippedAt.toISOString(),
        });
        continue;
      }
    }

    const stepStart = clock();
    const { primary, variables } = summarizeUpstreamInput(incoming, outputs, triggerPayload);

    if (input.prisma) {
      await upsertAutomationStepRun(input.prisma, {
        spaceId: input.spaceId,
        runId: input.runId,
        nodeId,
        nodeKind: node.kind,
        status: "running",
        input: primary,
        startedAt: stepStart,
      });
    }

    emit({
      type: "step_started",
      runId: input.runId,
      nodeId,
      nodeKind: node.kind,
      stepIndex: index + 1,
      totalSteps: plan.orderedNodeIds.length,
      at: stepStart.toISOString(),
    });

    try {
      let stepOutput: WorkflowStepOutput = {};
      let branchTaken: WorkflowEdgeBranch | null = null;

      if (node.kind === "trigger") {
        const text =
          typeof triggerPayload.text === "string"
            ? triggerPayload.text
            : strConfig(node, "sampleText");
        stepOutput = {
          text,
          json: triggerPayload,
          ...(triggerPayload.audio && typeof triggerPayload.audio === "object"
            ? { audio: triggerPayload.audio as WorkflowStepOutput["audio"] }
            : {}),
        };
      } else if (node.kind === "agent") {
        const botId = strConfig(node, "botId") || input.defaultBotId || "";
        if (!botId) throw new Error(`Agente "${nodeId}" precisa de um bot designado.`);
        const task = interpolateWorkflowTemplate(strConfig(node, "task"), variables);
        if (!handlers.runAgentStep) {
          throw new Error("Executor de etapa de agente não configurado.");
        }
        stepOutput = await handlers.runAgentStep({
          spaceId: input.spaceId,
          runId: input.runId,
          nodeId,
          botId,
          task,
          ...(strConfig(node, "modelProvider")
            ? { modelProvider: strConfig(node, "modelProvider") }
            : {}),
          ...(strConfig(node, "modelId") ? { modelId: strConfig(node, "modelId") } : {}),
          ...(strConfig(node, "thinkingLevel")
            ? { thinkingLevel: strConfig(node, "thinkingLevel") }
            : {}),
          upstream: variables,
          signal: input.signal,
          onDelta: (textDelta) => {
            emit({
              type: "step_delta",
              runId: input.runId,
              nodeId,
              textDelta,
              at: clock().toISOString(),
            });
          },
        });
      } else if (node.kind === "llm") {
        if (!handlers.runLlmStep) {
          throw new Error("Executor de etapa LLM não configurado.");
        }
        const prompt = interpolateWorkflowTemplate(strConfig(node, "prompt"), variables);
        const system = strConfig(node, "system")
          ? interpolateWorkflowTemplate(strConfig(node, "system"), variables)
          : undefined;
        stepOutput = await handlers.runLlmStep({
          spaceId: input.spaceId,
          runId: input.runId,
          nodeId,
          prompt,
          ...(system ? { system } : {}),
          ...(strConfig(node, "provider") ? { provider: strConfig(node, "provider") } : {}),
          ...(strConfig(node, "model") ? { model: strConfig(node, "model") } : {}),
          ...(strConfig(node, "effort") ? { effort: strConfig(node, "effort") } : {}),
          upstream: variables,
          signal: input.signal,
          onDelta: (textDelta) => {
            emit({
              type: "step_delta",
              runId: input.runId,
              nodeId,
              textDelta,
              at: clock().toISOString(),
            });
          },
        });
      } else if (node.kind === "condition") {
        const mode =
          strConfig(node, "mode") || (strConfig(node, "operator") ? "deterministic" : "llm");
        if (mode === "deterministic") {
          const rawOp = strConfig(node, "operator");
          const operator: WorkflowDeterministicOperator = DETERMINISTIC_OP_SET.has(rawOp)
            ? (rawOp as WorkflowDeterministicOperator)
            : "is_not_empty";
          const passed = evaluateDeterministicCondition(
            {
              operator,
              field: strConfig(node, "field") || null,
              compareValue:
                typeof node.config.compareValue === "string" ||
                typeof node.config.compareValue === "number" ||
                typeof node.config.compareValue === "boolean"
                  ? node.config.compareValue
                  : null,
            },
            primary,
          );
          branchTaken = passed ? "yes" : "no";
          stepOutput = { text: passed ? "Sim" : "Não", json: { passed, operator } };
        } else {
          if (!handlers.evaluateConditionWithLlm) {
            throw new Error("Avaliador LLM para condição em linguagem natural não configurado.");
          }
          const rule = interpolateWorkflowTemplate(strConfig(node, "rule"), variables);
          const verdict = await handlers.evaluateConditionWithLlm({
            spaceId: input.spaceId,
            rule,
            upstream: primary,
            ...(strConfig(node, "provider") ? { provider: strConfig(node, "provider") } : {}),
            ...(strConfig(node, "model") ? { model: strConfig(node, "model") } : {}),
            ...(strConfig(node, "effort") ? { effort: strConfig(node, "effort") } : {}),
            signal: input.signal,
          });
          branchTaken = verdict.passed ? "yes" : "no";
          stepOutput = {
            text: verdict.reason || (verdict.passed ? "Sim" : "Não"),
            json: { passed: verdict.passed, reason: verdict.reason ?? null },
            costMicros: verdict.costMicros ?? 0,
          };
        }
      } else if (node.kind === "approval") {
        if (input.approvalResolution && input.approvalResolution.nodeId === nodeId) {
          branchTaken = input.approvalResolution.decision;
          stepOutput = {
            text: branchTaken === "approved" ? "Aprovado" : "Rejeitado",
            json: { decision: branchTaken },
          };
        } else {
          const question = interpolateWorkflowTemplate(
            strConfig(node, "question") || "Aprovar continuação desta automação?",
            variables,
          );
          const requested = handlers.requestApproval
            ? await handlers.requestApproval({
                spaceId: input.spaceId,
                workflowId: input.workflowId,
                runId: input.runId,
                nodeId,
                question,
                upstream: variables,
              })
            : { approvalId: null };
          approvalId = requested.approvalId;
          const pausedAt = clock();
          if (input.prisma) {
            await upsertAutomationStepRun(input.prisma, {
              spaceId: input.spaceId,
              runId: input.runId,
              nodeId,
              nodeKind: node.kind,
              status: "waiting_approval",
              input: primary,
              output: { question, approvalId },
              startedAt: stepStart,
            });
            await updateAutomationRunStatus(input.prisma, input.spaceId, input.runId, {
              status: "waiting_approval",
              approvalId,
              totalCostMicros,
              clearLease: true,
            });
          }
          emit({
            type: "run_waiting_approval",
            runId: input.runId,
            nodeId,
            approvalId,
            at: pausedAt.toISOString(),
          });
          return {
            runId: input.runId,
            status: "waiting_approval",
            totalCostMicros,
            outputs: Object.fromEntries(outputs),
            skippedNodeIds,
            approvalId,
            error: null,
          };
        }
      } else if (node.kind === "voice") {
        if (!handlers.runVoiceStep) {
          throw new Error("Provedor de voz não configurado para esta etapa.");
        }
        const operation = strConfig(node, "operation") === "tts" ? "tts" : "stt";
        const primaryObj =
          primary && typeof primary === "object" && !Array.isArray(primary)
            ? (primary as Record<string, unknown>)
            : null;
        const text = strConfig(node, "text")
          ? interpolateWorkflowTemplate(strConfig(node, "text"), variables)
          : typeof primaryObj?.text === "string"
            ? primaryObj.text
            : typeof primary === "string"
              ? primary
              : undefined;
        const audio =
          primaryObj?.audio && typeof primaryObj.audio === "object"
            ? (primaryObj.audio as { url?: string; mimeType?: string; base64?: string })
            : undefined;
        stepOutput = await handlers.runVoiceStep({
          spaceId: input.spaceId,
          operation,
          ...(text !== undefined ? { text } : {}),
          ...(audio ? { audio } : {}),
          ...(strConfig(node, "voiceId") ? { voiceId: strConfig(node, "voiceId") } : {}),
          signal: input.signal,
        });
      } else if (node.kind === "account_action") {
        if (!handlers.runAccountAction) {
          throw new Error("Executor de ações de conta/CRM não configurado.");
        }
        const action = strConfig(node, "action") || "add_note";
        const renderedConfig: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node.config)) {
          renderedConfig[k] = typeof v === "string" ? interpolateWorkflowTemplate(v, variables) : v;
        }
        stepOutput = await handlers.runAccountAction({
          spaceId: input.spaceId,
          action,
          config: renderedConfig,
          upstream: variables,
        });
      } else if (node.kind === "output") {
        const target = strConfig(node, "target") || "notify";
        const title = interpolateWorkflowTemplate(strConfig(node, "title"), variables);
        const rawMessage = strConfig(node, "message");
        const primaryText =
          primary &&
          typeof primary === "object" &&
          "text" in primary &&
          typeof (primary as { text?: unknown }).text === "string"
            ? (primary as { text: string }).text
            : typeof primary === "string"
              ? primary
              : "";
        const message = rawMessage
          ? interpolateWorkflowTemplate(rawMessage, variables)
          : primaryText;

        if (target === "webhook_http") {
          const url = interpolateWorkflowTemplate(strConfig(node, "url"), variables).trim();
          if (!url) throw new Error(`Saída webhook "${nodeId}" precisa de uma URL válida.`);
          const method = (strConfig(node, "method") || "POST").toUpperCase();
          const requester = handlers.safeHttpRequest ?? fetchSafeHttpRequest;
          const resp = await requester(
            url,
            {
              method,
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                workflowId: input.workflowId,
                runId: input.runId,
                nodeId,
                title,
                message,
                input: primary,
              }),
            },
            {
              timeoutMs: 15_000,
              maxBytes: 256 * 1024,
              signal: input.signal,
            },
          );
          if (resp.status >= 400) {
            throw new Error(`Webhook retornou HTTP ${resp.status}.`);
          }
          stepOutput = {
            text: Buffer.from(resp.body).toString("utf8").slice(0, 1000),
            json: { status: resp.status, url: resp.url },
          };
        } else {
          if (!handlers.deliverOutput) {
            throw new Error(`Destino de saída "${target}" não configurado.`);
          }
          stepOutput = await handlers.deliverOutput({
            spaceId: input.spaceId,
            target,
            title,
            message,
            config: node.config,
            upstream: variables,
            signal: input.signal,
          });
        }
      } else if (node.kind === "media") {
        stepOutput = {
          text: interpolateWorkflowTemplate(strConfig(node, "caption"), variables),
          json: { url: strConfig(node, "url") || null },
        };
      }

      const stepEnd = clock();
      const durationMs = Math.max(0, stepEnd.getTime() - stepStart.getTime());
      const stepCost = Math.max(0, Math.round(stepOutput.costMicros ?? 0));
      totalCostMicros += stepCost;

      const normalizedOutput = {
        ...(stepOutput.text !== undefined ? { text: stepOutput.text } : {}),
        ...(stepOutput.json !== undefined ? { json: stepOutput.json } : {}),
        ...(stepOutput.audio !== undefined ? { audio: stepOutput.audio } : {}),
      };

      outputs.set(nodeId, normalizedOutput);
      branchTakenByNode.set(nodeId, branchTaken);
      completedNodeIds.add(nodeId);

      if (input.prisma) {
        await upsertAutomationStepRun(input.prisma, {
          spaceId: input.spaceId,
          runId: input.runId,
          nodeId,
          nodeKind: node.kind,
          status: "completed",
          input: primary,
          output: normalizedOutput,
          artifacts: stepOutput.artifacts ?? [],
          branchTaken,
          durationMs,
          costMicros: stepCost,
          startedAt: stepStart,
          finishedAt: stepEnd,
        });
      }

      emit({
        type: "step_completed",
        runId: input.runId,
        nodeId,
        output: normalizedOutput,
        branchTaken,
        durationMs,
        costMicros: stepCost,
        at: stepEnd.toISOString(),
      });
    } catch (cause) {
      const stepEnd = clock();
      const durationMs = Math.max(0, stepEnd.getTime() - stepStart.getTime());
      const message = cause instanceof Error ? cause.message : String(cause);

      if (input.prisma) {
        await upsertAutomationStepRun(input.prisma, {
          spaceId: input.spaceId,
          runId: input.runId,
          nodeId,
          nodeKind: node.kind,
          status: "failed",
          input: primary,
          durationMs,
          error: message,
          startedAt: stepStart,
          finishedAt: stepEnd,
        });
        await updateAutomationRunStatus(input.prisma, input.spaceId, input.runId, {
          status: "failed",
          totalCostMicros,
          error: message,
          finishedAt: stepEnd,
          clearLease: true,
        });
      }

      emit({
        type: "step_failed",
        runId: input.runId,
        nodeId,
        error: message,
        durationMs,
        at: stepEnd.toISOString(),
      });
      emit({
        type: "run_completed",
        runId: input.runId,
        status: "failed",
        totalCostMicros,
        error: message,
        at: stepEnd.toISOString(),
      });

      return {
        runId: input.runId,
        status: "failed",
        totalCostMicros,
        outputs: Object.fromEntries(outputs),
        skippedNodeIds,
        approvalId,
        error: message,
      };
    }
  }

  const finishedAt = clock();
  if (input.prisma) {
    await updateAutomationRunStatus(input.prisma, input.spaceId, input.runId, {
      status: "completed",
      totalCostMicros,
      finishedAt,
      clearLease: true,
    });
  }
  emit({
    type: "run_completed",
    runId: input.runId,
    status: "completed",
    totalCostMicros,
    error: null,
    at: finishedAt.toISOString(),
  });

  return {
    runId: input.runId,
    status: "completed",
    totalCostMicros,
    outputs: Object.fromEntries(outputs),
    skippedNodeIds,
    approvalId,
    error: null,
  };
}
