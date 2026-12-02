import type { WorkflowRunHandlers } from "@althius/adapters";
import { executeWorkflowRun } from "@althius/adapters";
import type {
  AutomationRunEvent,
  WorkflowEdgeBranch,
  WorkflowTriggerKind,
} from "@althius/contracts";
import {
  claimAutomationRunForResume,
  createAutomationRun,
  createAutomationWorkflow,
  createCustomSignal,
  deleteAutomationWorkflow,
  deleteCustomSignal,
  duplicateAutomationWorkflow,
  getAutomationRun,
  getAutomationWorkflow,
  listAutomationRuns,
  listAutomationWorkflows,
  listCustomSignals,
  listWaitingApprovalAutomationRuns,
  rotateAutomationWebhookSecret,
  updateAutomationRunStatus,
  updateAutomationWorkflow,
  updateCustomSignal,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

const MAX_BUFFERED_RUN_EVENTS = 250;
const RUN_BUFFER_TTL_MS = 5 * 60 * 1000;

type ActiveRunEntry = {
  spaceId: string;
  controller: AbortController;
};

type RunEventChannel = {
  spaceId: string;
  events: AutomationRunEvent[];
  terminal: boolean;
  listeners: Set<(event: AutomationRunEvent) => void>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
};

function isTerminalRunEvent(event: AutomationRunEvent): boolean {
  return event.type === "run_completed" || event.type === "run_waiting_approval";
}

function mapValidationError(cause: unknown): never {
  if (cause instanceof ORPCError) throw cause;
  const message = cause instanceof Error ? cause.message : "Invalid automation workflow.";
  throw new ORPCError("BAD_REQUEST", { message });
}

export function automationsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const activeRuns = new Map<string, ActiveRunEntry>();
  const channels = new Map<string, RunEventChannel>();

  const getOrCreateChannel = (runId: string, spaceId: string): RunEventChannel => {
    let channel = channels.get(runId);
    if (!channel) {
      channel = { spaceId, events: [], terminal: false, listeners: new Set() };
      channels.set(runId, channel);
    }
    return channel;
  };

  const publishEvent = (spaceId: string, event: AutomationRunEvent) => {
    const channel = getOrCreateChannel(event.runId, spaceId);
    if (channel.events.length < MAX_BUFFERED_RUN_EVENTS) {
      channel.events.push(event);
    }
    if (isTerminalRunEvent(event)) {
      channel.terminal = true;
      if (channel.cleanupTimer) clearTimeout(channel.cleanupTimer);
      channel.cleanupTimer = setTimeout(() => {
        channels.delete(event.runId);
      }, RUN_BUFFER_TTL_MS);
    }
    for (const listener of channel.listeners) {
      listener(event);
    }
  };

  const defaultHandlers: WorkflowRunHandlers = {
    deliverOutput: async ({ target, title, message }) => ({
      text: `[${target}] ${title ? `${title}: ` : ""}${message}`.trim(),
    }),
    ...deps.automationHandlers,
  };

  return {
    automations: {
      list: authed.automations.list.handler(({ context }) =>
        listAutomationWorkflows(deps.prisma, context.actor.spaceId),
      ),
      get: authed.automations.get.handler(async ({ context, input }) => {
        const workflow = await getAutomationWorkflow(deps.prisma, context.actor.spaceId, input.id);
        if (!workflow) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });
        return workflow;
      }),
      create: authed.automations.create.handler(async ({ context, input }) => {
        try {
          return await createAutomationWorkflow(deps.prisma, context.actor.spaceId, input, {
            userId: context.actor.userId,
          });
        } catch (cause) {
          mapValidationError(cause);
        }
      }),
      update: authed.automations.update.handler(async ({ context, input }) => {
        try {
          const updated = await updateAutomationWorkflow(deps.prisma, context.actor.spaceId, input);
          if (!updated) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });
          return updated;
        } catch (cause) {
          mapValidationError(cause);
        }
      }),
      delete: authed.automations.delete.handler(async ({ context, input }) => {
        const deleted = await deleteAutomationWorkflow(
          deps.prisma,
          context.actor.spaceId,
          input.id,
        );
        return { deleted };
      }),
      duplicate: authed.automations.duplicate.handler(async ({ context, input }) => {
        const copy = await duplicateAutomationWorkflow(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          {
            name: input.name,
            userId: context.actor.userId,
          },
        );
        if (!copy) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });
        return copy;
      }),
      rotateWebhookSecret: authed.automations.rotateWebhookSecret.handler(
        async ({ context, input }) => {
          const rotated = await rotateAutomationWebhookSecret(
            deps.prisma,
            context.actor.spaceId,
            input.id,
          );
          if (!rotated) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });
          return rotated;
        },
      ),
      run: authed.automations.run.handler(async ({ context, input }) => {
        const spaceId = context.actor.spaceId;
        const workflow = await getAutomationWorkflow(deps.prisma, spaceId, input.workflowId);
        if (!workflow) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });

        const triggerNode = input.triggerNodeId
          ? workflow.graph.nodes.find((n) => n.id === input.triggerNodeId)
          : workflow.graph.nodes.find((n) => n.kind === "trigger");
        const rawTriggerKind =
          triggerNode && typeof triggerNode.config.triggerKind === "string"
            ? triggerNode.config.triggerKind
            : "manual";
        const triggerType = (
          ["manual", "schedule", "signal", "whatsapp", "email", "funnel_event", "webhook"].includes(
            rawTriggerKind,
          )
            ? rawTriggerKind
            : "manual"
        ) as WorkflowTriggerKind;

        const run = await createAutomationRun(deps.prisma, {
          spaceId,
          workflowId: workflow.id,
          triggerNodeId: input.triggerNodeId ?? triggerNode?.id ?? null,
          triggerType,
          triggerPayload: input.payload ?? null,
          startedFromNodeId: input.fromNodeId ?? null,
        });

        const controller = new AbortController();
        activeRuns.set(run.id, { spaceId, controller });
        getOrCreateChannel(run.id, spaceId);

        void executeWorkflowRun({
          prisma: deps.prisma,
          spaceId,
          workflowId: workflow.id,
          runId: run.id,
          graph: workflow.graph,
          defaultBotId: workflow.defaultBotId,
          triggerNodeId: run.triggerNodeId,
          triggerType,
          triggerPayload: input.payload ?? null,
          fromNodeId: input.fromNodeId ?? null,
          handlers: defaultHandlers,
          signal: controller.signal,
          onEvent: (event) => publishEvent(spaceId, event),
        })
          .catch(async (cause) => {
            const message = cause instanceof Error ? cause.message : String(cause);
            await updateAutomationRunStatus(deps.prisma, spaceId, run.id, {
              status: "failed",
              error: message,
              finishedAt: new Date(),
              clearLease: true,
            }).catch(() => undefined);
            publishEvent(spaceId, {
              type: "run_completed",
              runId: run.id,
              status: "failed",
              totalCostMicros: 0,
              error: message,
              at: new Date().toISOString(),
            });
          })
          .finally(() => {
            activeRuns.delete(run.id);
          });

        return run;
      }),
      cancelRun: authed.automations.cancelRun.handler(async ({ context, input }) => {
        const spaceId = context.actor.spaceId;
        const active = activeRuns.get(input.runId);
        if (active && active.spaceId === spaceId) {
          active.controller.abort();
          return { cancelled: true };
        }
        const existing = await getAutomationRun(deps.prisma, spaceId, input.runId);
        if (!existing) throw new ORPCError("NOT_FOUND", { message: "Automation run not found." });
        if (
          existing.status === "queued" ||
          existing.status === "running" ||
          existing.status === "waiting_approval"
        ) {
          await updateAutomationRunStatus(deps.prisma, spaceId, input.runId, {
            status: "cancelled",
            error: "Execução interrompida pelo usuário.",
            finishedAt: new Date(),
            clearLease: true,
          });
          publishEvent(spaceId, {
            type: "run_completed",
            runId: input.runId,
            status: "cancelled",
            totalCostMicros: existing.totalCostMicros,
            error: "Execução interrompida pelo usuário.",
            at: new Date().toISOString(),
          });
          return { cancelled: true };
        }
        return { cancelled: false };
      }),
      listRuns: authed.automations.listRuns.handler(({ context, input }) =>
        listAutomationRuns(deps.prisma, context.actor.spaceId, input ?? {}),
      ),
      getRun: authed.automations.getRun.handler(async ({ context, input }) => {
        const run = await getAutomationRun(deps.prisma, context.actor.spaceId, input.runId);
        if (!run) throw new ORPCError("NOT_FOUND", { message: "Automation run not found." });
        return run;
      }),
      subscribeRun: authed.automations.subscribeRun.handler(async function* ({ context, input }) {
        const spaceId = context.actor.spaceId;
        const run = await getAutomationRun(deps.prisma, spaceId, input.runId);
        if (!run) throw new ORPCError("NOT_FOUND", { message: "Automation run not found." });

        const channel = channels.get(input.runId);
        if (!channel || channel.spaceId !== spaceId) {
          yield {
            type: "run_completed" as const,
            runId: run.id,
            status: run.status,
            totalCostMicros: run.totalCostMicros,
            error: run.error,
            at: run.finishedAt ?? run.createdAt,
          };
          return;
        }

        const queue: AutomationRunEvent[] = [...channel.events];
        let wake: (() => void) | null = null;
        const onEvent = (event: AutomationRunEvent) => {
          queue.push(event);
          wake?.();
          wake = null;
        };
        const onAbort = () => {
          wake?.();
          wake = null;
        };

        channel.listeners.add(onEvent);
        context.signal?.addEventListener("abort", onAbort, { once: true });

        try {
          while (!context.signal?.aborted) {
            while (queue.length > 0) {
              const next = queue.shift()!;
              yield next;
              if (isTerminalRunEvent(next)) return;
            }
            if (channel.terminal) return;
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        } finally {
          channel.listeners.delete(onEvent);
          context.signal?.removeEventListener("abort", onAbort);
        }
      }),
      listPendingApprovals: authed.automations.listPendingApprovals.handler(({ context }) =>
        listWaitingApprovalAutomationRuns(deps.prisma, context.actor.spaceId),
      ),
      resolveApproval: authed.automations.resolveApproval.handler(async ({ context, input }) => {
        const spaceId = context.actor.spaceId;
        const existing = await getAutomationRun(deps.prisma, spaceId, input.runId);
        if (!existing) throw new ORPCError("NOT_FOUND", { message: "Automation run not found." });
        if (existing.status !== "waiting_approval") {
          throw new ORPCError("BAD_REQUEST", {
            message: "Esta execução não está aguardando aprovação.",
          });
        }
        const workflow = await getAutomationWorkflow(deps.prisma, spaceId, existing.workflowId);
        if (!workflow) throw new ORPCError("NOT_FOUND", { message: "Automation not found." });

        const waitingStep = existing.steps?.find((step) => step.status === "waiting_approval");
        const approvalNodeId =
          waitingStep?.nodeId ?? workflow.graph.nodes.find((n) => n.kind === "approval")?.id;
        if (!approvalNodeId) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Nó de aprovação não encontrado nesta automação.",
          });
        }

        const claimed = await claimAutomationRunForResume(deps.prisma, spaceId, existing.id, {
          leaseOwner: `api:${context.actor.userId}`,
        });
        if (!claimed) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Esta aprovação já está sendo processada ou foi decidida.",
          });
        }

        const seedOutputs = new Map<string, unknown>();
        const seedBranches = new Map<string, WorkflowEdgeBranch | null>();
        for (const step of existing.steps ?? []) {
          if (step.status === "completed") {
            seedOutputs.set(step.nodeId, step.output ?? null);
            if (step.branchTaken) seedBranches.set(step.nodeId, step.branchTaken);
          }
        }

        const controller = new AbortController();
        activeRuns.set(existing.id, { spaceId, controller });
        const channel = getOrCreateChannel(existing.id, spaceId);
        channel.terminal = false;

        void executeWorkflowRun({
          prisma: deps.prisma,
          spaceId,
          workflowId: workflow.id,
          runId: existing.id,
          graph: workflow.graph,
          defaultBotId: workflow.defaultBotId,
          triggerNodeId: existing.triggerNodeId,
          triggerType: existing.triggerType,
          fromNodeId: approvalNodeId,
          seedOutputs,
          seedBranches,
          approvalResolution: { nodeId: approvalNodeId, decision: input.decision },
          handlers: defaultHandlers,
          signal: controller.signal,
          onEvent: (event) => publishEvent(spaceId, event),
        })
          .catch(async (cause) => {
            const message = cause instanceof Error ? cause.message : String(cause);
            await updateAutomationRunStatus(deps.prisma, spaceId, existing.id, {
              status: "failed",
              error: message,
              finishedAt: new Date(),
              clearLease: true,
            }).catch(() => undefined);
            publishEvent(spaceId, {
              type: "run_completed",
              runId: existing.id,
              status: "failed",
              totalCostMicros: existing.totalCostMicros,
              error: message,
              at: new Date().toISOString(),
            });
          })
          .finally(() => {
            activeRuns.delete(existing.id);
          });

        return { ...existing, status: "running" as const };
      }),
    },
    customSignals: {
      list: authed.customSignals.list.handler(({ context }) =>
        listCustomSignals(deps.prisma, context.actor.spaceId),
      ),
      create: authed.customSignals.create.handler(({ context, input }) =>
        createCustomSignal(deps.prisma, context.actor.spaceId, input, {
          userId: context.actor.userId,
        }),
      ),
      update: authed.customSignals.update.handler(async ({ context, input }) => {
        const updated = await updateCustomSignal(deps.prisma, context.actor.spaceId, input);
        if (!updated) throw new ORPCError("NOT_FOUND", { message: "Custom signal not found." });
        return updated;
      }),
      delete: authed.customSignals.delete.handler(async ({ context, input }) => {
        const deleted = await deleteCustomSignal(deps.prisma, context.actor.spaceId, input.id);
        return { deleted };
      }),
    },
  };
}
