// Execução de um fluxo do Althius pelo motor clonado do OpenBot (W2e).
// O adaptador: carrega o estado SQLite do espaço (Postgres, RLS), espelha o grafo do Althius no motor, inicia/continua
// a execução, espera o motor assentar (passos de agente/LLM são resolvidos pelas dependências abaixo), grava o estado
// e sincroniza automation_runs / automation_step_runs, que continuam sendo o que a tela lê.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AutomationRunEvent,
  AutomationRunStatus,
  AutomationStepStatus,
  WorkflowEdgeBranch,
  WorkflowGraph,
  WorkflowNodeKind,
  WorkflowTriggerKind,
} from "@althius/contracts";
import { evaluateDeterministicCondition, interpolateWorkflowTemplate } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { updateAutomationRunStatus, upsertAutomationStepRun } from "@althius/db";
import {
  createWorkflows,
  type WorkflowNotice,
  type WorkflowsHandle,
} from "@althius/openbot-workflow-engine";
import { WorkflowGitHubStore } from "@althius/openbot-workflow-engine/github-store";
import { WorkflowRunStore } from "@althius/openbot-workflow-engine/run-store";
import { WorkflowStore } from "@althius/openbot-workflow-engine/store";
import { WorkflowTriggers, workflowScheduleDueAt } from "@althius/openbot-workflow-engine/triggers";
import type {
  WorkflowGraph as EngineGraph,
  WorkflowNode as EngineNode,
  WorkflowRunDetail,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { fetchSafeHttpRequest } from "../web-ssrf.js";
import type { WorkflowRunHandlers, WorkflowStepOutput } from "../workflow-runner.js";
import {
  type EngineStateStore,
  readLink,
  readLinkByEngine,
  withSpaceEngineState,
  writeLink,
} from "./engine-state.js";
import {
  ALTHIUS_CADENCE_CHECK_PREFIX,
  ALTHIUS_DETERMINISTIC_PREFIX,
  althiusConfigOf,
  convertAlthiusGraph,
} from "./graph-conversion.js";

export interface OpenBotWorkflowProviders extends WorkflowRunHandlers {
  /** Cadence checks (connection_accepted | replied | opened) for the company cadence drawn on the canvas. */
  evaluateCadenceCheck?: (input: {
    spaceId: string;
    condition: string;
    config: Record<string, unknown>;
    upstream: string;
  }) => Promise<boolean>;
}

export interface OpenBotWorkflowEngineOptions {
  state: EngineStateStore;
  prisma?: Pick<PrismaClient, "automationRun" | "automationStepRun">;
  providers?: OpenBotWorkflowProviders;
  timezone?: string;
  now?: () => Date;
}

export interface StartEngineRunInput {
  spaceId: string;
  workflowId: string;
  workflowName: string;
  runId: string;
  graph: WorkflowGraph;
  defaultBotId?: string | null;
  triggerNodeId?: string | null;
  triggerType?: WorkflowTriggerKind;
  triggerPayload?: Record<string, unknown> | null;
  fromNodeId?: string | null;
  onEvent?: (event: AutomationRunEvent) => void;
  signal?: AbortSignal;
}

export interface EngineRunOutcome {
  runId: string;
  status: AutomationRunStatus;
  error: string | null;
  approvalNodeId: string | null;
  nodes: Record<string, AutomationStepStatus>;
}

interface Delivery {
  status: "queued" | "completed" | "failed" | "cancelled";
  turnId: string | null;
  error: string | null;
  answer: string;
}

interface RunMeta {
  graph: WorkflowGraph;
  triggerPayload?: Record<string, unknown> | null;
  defaultBotId?: string | null;
}

const OPEN_ENGINE_RUN = new Set(["running", "stopping"]);

function engineRunStatusToAlthius(status: string): AutomationRunStatus {
  switch (status) {
    case "done":
      return "completed";
    case "failed":
      return "failed";
    case "stopped":
      return "cancelled";
    case "approval":
      return "waiting_approval";
    default:
      return "running";
  }
}

function engineStepStatusToAlthius(status: string): AutomationStepStatus {
  switch (status) {
    case "done":
      return "completed";
    case "failed":
      return "failed";
    case "approval":
      return "waiting_approval";
    case "skipped":
    case "stopped":
      return "skipped";
    default:
      return "running";
  }
}

function textOfOutput(output: WorkflowStepOutput): string {
  if (typeof output.text === "string") return output.text;
  if (output.json !== undefined) return JSON.stringify(output.json);
  return "";
}

const CONDITION_PROMPT_HEAD = "You judge one condition of a workflow.";
/** workflow-walk.ts agentStepText: the upstream input of an agent step comes after this block. */
const AGENT_INPUT_BLOCK = "\n\n--- input ---\n";

/** Removes the OpenBot agent preamble from a mirrored agent step input (real agents get the task separately). */
function upstreamOfAgentInput(text: string): string {
  if (!text.startsWith('The workflow "')) return text;
  const at = text.indexOf(AGENT_INPUT_BLOCK);
  return at < 0 ? "" : text.slice(at + AGENT_INPUT_BLOCK.length);
}

function parseConditionPrompt(prompt: string): { rule: string; input: string } | null {
  if (!prompt.startsWith(CONDITION_PROMPT_HEAD)) return null;
  const marker = "\n\nCondition: ";
  const start = prompt.indexOf(marker);
  if (start < 0) return null;
  const rest = prompt.slice(start + marker.length);
  const split = rest.indexOf("\n\n--- input ---\n");
  if (split < 0) return { rule: rest, input: "" };
  const input = rest.slice(split + "\n\n--- input ---\n".length);
  return { rule: rest.slice(0, split), input: input === "(empty)" ? "" : input };
}

export function createOpenBotWorkflowEngine(options: OpenBotWorkflowEngineOptions) {
  const providers = options.providers ?? {};
  const timezone = () => options.timezone ?? "America/Sao_Paulo";
  const clock = options.now ?? (() => new Date());

  async function withEngine<T>(
    spaceId: string,
    work: (ctx: {
      engine: WorkflowsHandle;
      db: DatabaseSync;
      runs: WorkflowRunStore;
      store: WorkflowStore;
    }) => Promise<T>,
  ): Promise<T> {
    return withSpaceEngineState(options.state, spaceId, async (session) => {
      const database = session.database;
      const store = new WorkflowStore({ database, nextDueAt: workflowScheduleDueAt(timezone) });
      const runs = new WorkflowRunStore({ database });
      const github = new WorkflowGitHubStore({ database });
      const readDelivery = (deliveryId: string): Delivery | null => {
        const row = database.connection
          .prepare(
            "SELECT status, turn_id, error, answer FROM althius_deliveries WHERE delivery_id = ?",
          )
          .get(deliveryId) as
          | {
              status: Delivery["status"];
              turn_id: string | null;
              error: string | null;
              answer: string;
            }
          | undefined;
        return row
          ? { status: row.status, turnId: row.turn_id, error: row.error, answer: row.answer }
          : null;
      };
      const writeDelivery = (deliveryId: string, delivery: Delivery) => {
        database.connection
          .prepare(
            `INSERT INTO althius_deliveries (delivery_id, status, turn_id, error, answer) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(delivery_id) DO UPDATE SET status = excluded.status, turn_id = excluded.turn_id,
               error = excluded.error, answer = excluded.answer`,
          )
          .run(deliveryId, delivery.status, delivery.turnId, delivery.error, delivery.answer);
      };

      const stepOfKey = (idempotencyKey: string) => {
        const match = /^workflow-step:([^:]+)/.exec(idempotencyKey);
        return match?.[1] ? runs.step(match[1]) : null;
      };

      const engine = await Effect.runPromise(
        createWorkflows({
          store,
          runs,
          github,
          delivery: (deliveryId) => {
            const found = readDelivery(deliveryId);
            return found
              ? { status: found.status, turnId: found.turnId, error: found.error }
              : null;
          },
          turnAnswer: (_agentId, turnId) => readDelivery(turnId)?.answer ?? null,
          sendHandoff: (input) =>
            Effect.promise(async () => {
              const id = `althius-delivery-${randomUUID()}`;
              const step = stepOfKey(input.idempotencyKey);
              const located = step
                ? locateNode(database.connection, step.workflowId, step.nodeId)
                : null;
              try {
                const answer = await runMirroredAgentStep({
                  spaceId,
                  db: database.connection,
                  engineWorkflowId: step?.workflowId ?? input.run.routineId,
                  engineRunId: step?.runId ?? null,
                  node: located,
                  input: upstreamOfAgentInput(step?.input ?? input.text),
                  runs,
                });
                writeDelivery(id, { status: "completed", turnId: id, error: null, answer });
              } catch (cause) {
                writeDelivery(id, {
                  status: "failed",
                  turnId: id,
                  error: cause instanceof Error ? cause.message : String(cause),
                  answer: "",
                });
              }
              return id;
            }),
          stopDelivery: () => Effect.void,
          generateText: (request) =>
            Effect.tryPromise({
              try: () => generate(spaceId, request.prompt),
              catch: (cause) => ({
                message: cause instanceof Error ? cause.message : String(cause),
              }),
            }),
          notify: (notice: WorkflowNotice) => {
            notices.push(notice);
          },
          connectionOn: () => false,
          post: () => Effect.succeed({ failure: "not-running" as const }),
          changed: () => undefined,
          rearm: () => undefined,
          timezone,
          githubApp: () => null,
        }),
      );
      try {
        return await work({ engine, db: database.connection, runs, store });
      } finally {
        await Effect.runPromise(engine.close());
      }
    });
  }

  const notices: WorkflowNotice[] = [];

  function locateNode(
    db: DatabaseSync,
    engineWorkflowId: string,
    nodeId: string,
  ): EngineNode | null {
    const row = db
      .prepare(
        `SELECT graph_json FROM workflow_runs WHERE workflow_id = ? ORDER BY number DESC LIMIT 1`,
      )
      .get(engineWorkflowId) as { graph_json: string } | undefined;
    const graphs: EngineGraph[] = [];
    if (row) graphs.push(JSON.parse(row.graph_json) as EngineGraph);
    for (const graph of graphs) {
      const node = graph.nodes.find((candidate) => candidate.id === nodeId);
      if (node) return node;
    }
    return null;
  }

  function metaOfRun(
    db: DatabaseSync,
    engineRunId: string | null,
  ): { althiusRunId: string | null; meta: RunMeta | null } {
    if (!engineRunId) return { althiusRunId: null, meta: null };
    let althiusRunId = readLinkByEngine(db, "run", engineRunId);
    if (!althiusRunId) {
      // The engine can start steps before the adapter links the ids: the manual idempotency key is `manual:<althius run>`.
      const row = db
        .prepare("SELECT idempotency_key FROM workflow_runs WHERE run_id = ?")
        .get(engineRunId) as { idempotency_key: string } | undefined;
      const key = row?.idempotency_key ?? "";
      if (key.startsWith("manual:")) althiusRunId = key.slice("manual:".length);
    }
    if (!althiusRunId) return { althiusRunId: null, meta: null };
    const row = db
      .prepare("SELECT meta_json FROM althius_links WHERE kind = 'run' AND althius_id = ?")
      .get(althiusRunId) as { meta_json: string | null } | undefined;
    return { althiusRunId, meta: row?.meta_json ? (JSON.parse(row.meta_json) as RunMeta) : null };
  }

  /** Althius templates: {{nodeId}} is the node's output text, {{nodeId.text}} the same, {{trigger}} the payload. */
  function upstreamVariables(
    meta: RunMeta | null,
    input: string,
    engineRunId: string | null,
    runs: WorkflowRunStore,
  ): Record<string, unknown> {
    const variables: Record<string, unknown> = {
      trigger: meta?.triggerPayload ?? {},
      input: { text: input },
    };
    if (!engineRunId) return variables;
    const latest = new Map<string, { attempt: number; output: string | null }>();
    for (const step of runs.steps(engineRunId)) {
      const current = latest.get(step.nodeId);
      if (!current || step.attempt >= current.attempt) latest.set(step.nodeId, step);
    }
    const triggerIds = new Set(
      (meta?.graph.nodes ?? []).filter((node) => node.kind === "trigger").map((node) => node.id),
    );
    for (const [nodeId, step] of latest) {
      if (triggerIds.has(nodeId)) {
        // Same as the Althius runner: the trigger's text is payload.text (or the node's sample text).
        const payload = meta?.triggerPayload ?? {};
        const sample = meta?.graph.nodes.find((node) => node.id === nodeId)?.config.sampleText;
        const text =
          typeof payload.text === "string"
            ? payload.text
            : typeof sample === "string"
              ? sample
              : "";
        variables[nodeId] = { ...payload, text };
        continue;
      }
      const text = upstreamOfAgentInput(step.output ?? "");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      const value: Record<string, unknown> =
        json && typeof json === "object" && !Array.isArray(json)
          ? { ...(json as Record<string, unknown>) }
          : {};
      variables[nodeId] = { ...value, text };
    }
    return variables;
  }

  /**
   * Whether an approval on this output's own path approved exactly the text about to go out. An approval
   * elsewhere in the run, or text changed after the approval (a later step, a template), does not count.
   */
  function approvedOutput(
    runs: WorkflowRunStore,
    engineRunId: string | null,
    outputNodeId: string,
    message: string,
  ): boolean {
    const run = engineRunId ? runs.run(engineRunId) : null;
    if (!run || !engineRunId) return false;
    const kindOf = new Map(run.graph.nodes.map((node) => [node.id, node.kind]));
    const upstream = new Set<string>();
    const pending = [outputNodeId];
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      for (const edge of run.graph.edges) {
        if (edge.to !== id || upstream.has(edge.from)) continue;
        // A rejected approval's branch never carries that approval's consent.
        if (kindOf.get(edge.from) === "approval" && edge.branch === "no") continue;
        upstream.add(edge.from);
        pending.push(edge.from);
      }
    }
    return runs
      .steps(engineRunId)
      .some(
        (step) =>
          step.kind === "approval" &&
          step.status === "done" &&
          step.branch === "yes" &&
          upstream.has(step.nodeId) &&
          step.output === message,
      );
  }

  async function runMirroredAgentStep(input: {
    spaceId: string;
    db: DatabaseSync;
    engineWorkflowId: string;
    engineRunId: string | null;
    node: EngineNode | null;
    input: string;
    runs: WorkflowRunStore;
  }): Promise<string> {
    const node = input.node;
    const { althiusRunId, meta } = metaOfRun(input.db, input.engineRunId);
    const althiusWorkflowId =
      readLinkByEngine(input.db, "workflow", input.engineWorkflowId) ?? input.engineWorkflowId;
    const runId = althiusRunId ?? input.engineRunId ?? "";
    const nodeId = node?.id ?? "";
    const kind = node
      ? String(node.fields.althiusNode ?? node.fields.althiusKind ?? node.kind)
      : "agent";
    const config = node ? althiusConfigOf(node) : {};
    const variables = upstreamVariables(meta, input.input, input.engineRunId, input.runs);
    const upstream = { text: input.input };

    switch (kind) {
      case "output": {
        const target = typeof config.target === "string" ? config.target : "notify";
        const title = interpolateWorkflowTemplate(
          typeof config.title === "string" ? config.title : "",
          variables,
        );
        const rawMessage = typeof config.message === "string" ? config.message : "";
        const message = rawMessage
          ? interpolateWorkflowTemplate(rawMessage, variables)
          : input.input;
        if (target === "webhook_http") {
          const url = interpolateWorkflowTemplate(
            typeof config.url === "string" ? config.url : "",
            variables,
          ).trim();
          if (!url) throw new Error(`Saída webhook "${nodeId}" precisa de uma URL válida.`);
          if (!approvedOutput(input.runs, input.engineRunId, nodeId, message)) {
            return "Webhook preparado. Nada foi enviado: falta aprovar este conteúdo antes desta saída.";
          }
          const requester = providers.safeHttpRequest ?? fetchSafeHttpRequest;
          const resp = await requester(
            url,
            {
              method: (typeof config.method === "string" ? config.method : "POST").toUpperCase(),
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                workflowId: althiusWorkflowId,
                runId,
                nodeId,
                title,
                message,
              }),
            },
            { timeoutMs: 15_000, maxBytes: 256 * 1024 },
          );
          if (resp.status >= 400) throw new Error(`Webhook retornou HTTP ${resp.status}.`);
          return Buffer.from(resp.body).toString("utf8").slice(0, 1000);
        }
        if (!providers.deliverOutput)
          throw new Error(`Destino de saída "${target}" não configurado.`);
        return textOfOutput(
          await providers.deliverOutput({
            spaceId: input.spaceId,
            target,
            title,
            message,
            config,
            upstream: variables,
            approved: approvedOutput(input.runs, input.engineRunId, nodeId, message),
          }),
        );
      }
      case "voice": {
        if (!providers.runVoiceStep)
          throw new Error("Provedor de voz não configurado para esta etapa.");
        const operation = config.operation === "tts" ? "tts" : "stt";
        const text =
          typeof config.text === "string" && config.text
            ? interpolateWorkflowTemplate(config.text, variables)
            : input.input;
        return textOfOutput(
          await providers.runVoiceStep({
            spaceId: input.spaceId,
            operation,
            text,
            ...(typeof config.voiceId === "string" ? { voiceId: config.voiceId } : {}),
          }),
        );
      }
      case "media": {
        const caption =
          typeof config.caption === "string"
            ? interpolateWorkflowTemplate(config.caption, variables)
            : "";
        return caption || input.input;
      }
      case "account_action":
      case "signal":
      case "account":
      case "cadence_step": {
        if (!providers.runAccountAction)
          throw new Error("Executor de ações de conta/CRM não configurado.");
        const rendered: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(config)) {
          rendered[key] =
            typeof value === "string" ? interpolateWorkflowTemplate(value, variables) : value;
        }
        const action =
          typeof config.action === "string"
            ? config.action
            : kind === "cadence_step" || kind === "signal" || kind === "account"
              ? kind
              : "add_note";
        return textOfOutput(
          await providers.runAccountAction({
            spaceId: input.spaceId,
            action,
            config: rendered,
            upstream: variables,
          }),
        );
      }
      default: {
        if (!providers.runAgentStep) throw new Error("Agente não configurado para esta etapa.");
        const botId =
          (typeof config.botId === "string" && config.botId) ||
          meta?.defaultBotId ||
          (node ? String(node.fields.agentId ?? "") : "");
        const task = interpolateWorkflowTemplate(
          typeof config.task === "string" ? config.task : "",
          variables,
        );
        return textOfOutput(
          await providers.runAgentStep({
            spaceId: input.spaceId,
            runId,
            nodeId,
            botId,
            task,
            upstream: { ...variables, upstream },
          }),
        );
      }
    }
  }

  async function generate(spaceId: string, prompt: string): Promise<string> {
    const condition = parseConditionPrompt(prompt);
    if (condition) {
      if (condition.rule.startsWith(ALTHIUS_DETERMINISTIC_PREFIX)) {
        const spec = JSON.parse(condition.rule.slice(ALTHIUS_DETERMINISTIC_PREFIX.length)) as {
          operator: string;
          field: string | null;
          compareValue: string | number | boolean | null;
        };
        const passed = evaluateDeterministicCondition(
          {
            operator: spec.operator as Parameters<
              typeof evaluateDeterministicCondition
            >[0]["operator"],
            field: spec.field,
            compareValue: spec.compareValue,
          },
          { text: condition.input },
        );
        return passed ? "yes" : "no";
      }
      if (condition.rule.startsWith(ALTHIUS_CADENCE_CHECK_PREFIX)) {
        const check = condition.rule.slice(ALTHIUS_CADENCE_CHECK_PREFIX.length).trim();
        if (!providers.evaluateCadenceCheck) {
          throw new Error("Verificação de cadência não configurada para esta etapa.");
        }
        const passed = await providers.evaluateCadenceCheck({
          spaceId,
          condition: check,
          config: {},
          upstream: condition.input,
        });
        return passed ? "yes" : "no";
      }
      if (!providers.evaluateConditionWithLlm) {
        throw new Error("Avaliador LLM para condição em linguagem natural não configurado.");
      }
      const verdict = await providers.evaluateConditionWithLlm({
        spaceId,
        rule: condition.rule,
        upstream: { text: condition.input },
      });
      return verdict.passed ? "yes" : "no";
    }
    if (!providers.runLlmStep)
      throw new Error("Modelo de linguagem não configurado para esta etapa.");
    const output = await providers.runLlmStep({
      spaceId,
      runId: "",
      nodeId: "",
      prompt,
      upstream: {},
    });
    return textOfOutput(output);
  }

  async function mirrorWorkflow(
    ctx: { engine: WorkflowsHandle; db: DatabaseSync },
    input: {
      workflowId: string;
      workflowName: string;
      graph: WorkflowGraph;
      defaultBotId?: string | null;
      active?: boolean;
    },
  ): Promise<string> {
    const converted = convertAlthiusGraph(input.graph, { defaultBotId: input.defaultBotId });
    let engineId = readLink(ctx.db, "workflow", input.workflowId);
    if (!engineId) {
      const created = await Effect.runPromise(
        ctx.engine.create({
          title: input.workflowName.slice(0, 160) || "Fluxo",
          graph: converted.graph,
        }),
      );
      engineId = created.summary.id;
      writeLink(ctx.db, "workflow", input.workflowId, engineId);
    } else {
      const detail = await Effect.runPromise(ctx.engine.get(engineId));
      const saved = await Effect.runPromise(
        ctx.engine.saveGraph({
          workflowId: engineId,
          baseRevision: detail.revision,
          graph: converted.graph,
        }),
      );
      if (!saved.ok) throw new Error("O fluxo mudou enquanto era espelhado no motor.");
    }
    if (input.active !== undefined) {
      await Effect.runPromise(
        ctx.engine.setPaused({ workflowId: engineId, paused: !input.active }),
      );
    }
    return engineId;
  }

  async function settle(engine: WorkflowsHandle, engineRunId: string) {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      await Effect.runPromise(engine.sweep());
      const detail = await Effect.runPromise(engine.run(engineRunId));
      if (!OPEN_ENGINE_RUN.has(detail.run.status)) return detail;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return Effect.runPromise(engine.run(engineRunId));
  }

  async function syncRun(
    db: DatabaseSync,
    detail: WorkflowRunDetail,
    input: {
      spaceId: string;
      runId: string;
      graph: WorkflowGraph;
      onEvent?: (event: AutomationRunEvent) => void;
    },
  ): Promise<EngineRunOutcome> {
    void db;
    const status = engineRunStatusToAlthius(detail.run.status);
    const latest = new Map<string, (typeof detail.steps)[number]>();
    for (const step of detail.steps) {
      const current = latest.get(step.nodeId);
      if (!current || step.attempt >= current.attempt) latest.set(step.nodeId, step);
    }
    const nodes: Record<string, AutomationStepStatus> = {};
    let approvalNodeId: string | null = null;
    const kindOf = new Map(input.graph.nodes.map((node) => [node.id, node.kind]));
    for (const [nodeId, step] of latest) {
      const nodeKind = kindOf.get(nodeId);
      if (!nodeKind) continue;
      const stepStatus = engineStepStatusToAlthius(step.status);
      nodes[nodeId] = stepStatus;
      if (stepStatus === "waiting_approval") approvalNodeId = nodeId;
      let branchTaken: WorkflowEdgeBranch | null = null;
      if (step.branch) {
        if (nodeKind === "approval") branchTaken = step.branch === "yes" ? "approved" : "rejected";
        else branchTaken = step.branch;
      }
      if (options.prisma) {
        await upsertAutomationStepRun(options.prisma, {
          spaceId: input.spaceId,
          runId: input.runId,
          nodeId,
          nodeKind: nodeKind as WorkflowNodeKind,
          status: stepStatus,
          output: step.output === null ? null : { text: step.output },
          branchTaken,
          error: step.error,
          startedAt: step.startedAt ? new Date(step.startedAt) : null,
          finishedAt: step.endedAt ? new Date(step.endedAt) : null,
        });
      }
      if (stepStatus === "completed") {
        input.onEvent?.({
          type: "step_completed",
          runId: input.runId,
          nodeId,
          output: step.output === null ? null : { text: step.output },
          branchTaken,
          durationMs: 0,
          costMicros: 0,
          at: clock().toISOString(),
        });
      } else if (stepStatus === "failed") {
        input.onEvent?.({
          type: "step_failed",
          runId: input.runId,
          nodeId,
          error: step.error ?? "Falha na etapa.",
          durationMs: 0,
          at: clock().toISOString(),
        });
      } else if (stepStatus === "skipped") {
        input.onEvent?.({
          type: "step_skipped",
          runId: input.runId,
          nodeId,
          reason: "Ramo não selecionado pela condição/aprovação anterior.",
          at: clock().toISOString(),
        });
      }
    }
    const error = detail.run.error;
    if (options.prisma) {
      await updateAutomationRunStatus(options.prisma, input.spaceId, input.runId, {
        status,
        error,
        ...(status === "completed" || status === "failed" || status === "cancelled"
          ? { finishedAt: clock() }
          : {}),
        clearLease: status !== "running",
      });
    }
    if (status === "waiting_approval" && approvalNodeId) {
      input.onEvent?.({
        type: "run_waiting_approval",
        runId: input.runId,
        nodeId: approvalNodeId,
        approvalId: null,
        at: clock().toISOString(),
      });
    } else if (status !== "running") {
      input.onEvent?.({
        type: "run_completed",
        runId: input.runId,
        status,
        totalCostMicros: 0,
        error,
        at: clock().toISOString(),
      });
    }
    return { runId: input.runId, status, error, approvalNodeId, nodes };
  }

  async function startRun(input: StartEngineRunInput): Promise<EngineRunOutcome> {
    return withEngine(input.spaceId, async (ctx) => {
      const engineWorkflowId = await mirrorWorkflow(ctx, input);
      const fromNodeId = input.fromNodeId ?? input.triggerNodeId ?? undefined;
      const payload = input.triggerPayload ? JSON.stringify(input.triggerPayload) : undefined;
      const meta: RunMeta = {
        graph: input.graph,
        triggerPayload: input.triggerPayload ?? null,
        defaultBotId: input.defaultBotId ?? null,
      };
      writeLink(ctx.db, "run", input.runId, `pending:${input.runId}`, meta);
      const started = await Effect.runPromise(
        ctx.engine.startRun(
          {
            workflowId: engineWorkflowId,
            requestId: input.runId,
            ...(fromNodeId &&
            input.graph.nodes.some((node) => node.id === fromNodeId && node.kind === "trigger")
              ? { fromNodeId }
              : input.fromNodeId
                ? { fromNodeId: input.fromNodeId }
                : {}),
          },
          payload,
        ),
      );
      writeLink(ctx.db, "run", input.runId, started.run.id, meta);
      input.onEvent?.({
        type: "run_started",
        runId: input.runId,
        workflowId: input.workflowId,
        totalSteps: input.graph.nodes.length,
        at: clock().toISOString(),
      });
      const detail = await settle(ctx.engine, started.run.id);
      return syncRun(ctx.db, detail, input);
    });
  }

  async function decide(input: {
    spaceId: string;
    runId: string;
    approved: boolean;
    onEvent?: (event: AutomationRunEvent) => void;
  }): Promise<EngineRunOutcome> {
    return withEngine(input.spaceId, async (ctx) => {
      const engineRunId = readLink(ctx.db, "run", input.runId);
      if (!engineRunId) throw new Error("Execução não encontrada no motor de workflows.");
      const before = await Effect.runPromise(ctx.engine.run(engineRunId));
      const waiting = before.steps.find((step) => step.status === "approval");
      if (!waiting) throw new Error("Esta execução não está esperando aprovação.");
      await Effect.runPromise(ctx.engine.decide({ stepId: waiting.id, approved: input.approved }));
      const detail = await settle(ctx.engine, engineRunId);
      const { meta } = metaOfRun(ctx.db, engineRunId);
      return syncRun(ctx.db, detail, {
        spaceId: input.spaceId,
        runId: input.runId,
        graph: meta?.graph ?? { version: 1, nodes: [], edges: [] },
        onEvent: input.onEvent,
      });
    });
  }

  async function processDueSchedules(input: {
    spaceId: string;
    workflows: Array<{
      id: string;
      name: string;
      graph: WorkflowGraph;
      active: boolean;
      defaultBotId?: string | null;
    }>;
    createRun: (workflow: {
      id: string;
      triggerNodeId: string;
      scheduledFor: string;
    }) => Promise<string>;
    now?: Date;
  }): Promise<Array<{ workflowId: string; runId: string; outcome: EngineRunOutcome }>> {
    const started: Array<{
      engineRunId: string;
      engineWorkflowId: string;
      nodeId: string;
      scheduledFor: string;
    }> = [];
    await withEngine(input.spaceId, async (ctx) => {
      for (const workflow of input.workflows) {
        await mirrorWorkflow(ctx, {
          workflowId: workflow.id,
          workflowName: workflow.name,
          graph: workflow.graph,
          defaultBotId: workflow.defaultBotId,
          active: workflow.active,
        });
      }
      const triggers = new WorkflowTriggers({
        store: ctx.store,
        timezone,
        changed: () => undefined,
        start: (start) =>
          Effect.promise(async () => {
            await Effect.runPromise(ctx.engine.startScheduled(start));
            const row = ctx.db
              .prepare(
                `SELECT run_id FROM workflow_runs WHERE workflow_id = ? AND idempotency_key = ?`,
              )
              .get(start.workflowId, `workflow:${start.nodeId}:${start.scheduledFor}`) as
              | { run_id: string }
              | undefined;
            if (row)
              started.push({
                engineRunId: row.run_id,
                engineWorkflowId: start.workflowId,
                nodeId: start.nodeId,
                scheduledFor: start.scheduledFor,
              });
          }),
      });
      await Effect.runPromise(triggers.processDue(input.now ?? clock(), () => true));
    });
    const results: Array<{ workflowId: string; runId: string; outcome: EngineRunOutcome }> = [];
    for (const item of started) {
      const workflowId = await withEngine(input.spaceId, async (ctx) =>
        readLinkByEngine(ctx.db, "workflow", item.engineWorkflowId),
      );
      if (!workflowId) continue;
      const workflow = input.workflows.find((candidate) => candidate.id === workflowId);
      if (!workflow) continue;
      const runId = await input.createRun({
        id: workflowId,
        triggerNodeId: item.nodeId,
        scheduledFor: item.scheduledFor,
      });
      const outcome = await withEngine(input.spaceId, async (ctx) => {
        writeLink(ctx.db, "run", runId, item.engineRunId, {
          graph: workflow.graph,
          defaultBotId: workflow.defaultBotId ?? null,
        } satisfies RunMeta);
        const detail = await settle(ctx.engine, item.engineRunId);
        return syncRun(ctx.db, detail, { spaceId: input.spaceId, runId, graph: workflow.graph });
      });
      results.push({ workflowId, runId, outcome });
    }
    return results;
  }

  return { startRun, decide, processDueSchedules, notices };
}
