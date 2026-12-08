// Agendamento dos fluxos (W2e): o worker chama runDueWorkflowSchedules periodicamente. Para cada espaço com fluxos
// ativos de gatilho "schedule", o motor clonado do OpenBot (WorkflowTriggers.processDue) decide o que venceu pelo cron
// do nó de gatilho e inicia a execução; o adaptador cria a automation_run correspondente e sincroniza os passos.
import type { WorkflowGraph } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createAutomationRun } from "@althius/db";
import { createOpenBotWorkflowEngine, type OpenBotWorkflowProviders } from "./engine-runner.js";
import { createPostgresEngineStateStore, type EngineStateStore } from "./engine-state.js";

type SchedulerPrisma = Pick<
  PrismaClient,
  "automationWorkflow" | "automationRun" | "automationStepRun" | "openBotWorkflowEngineState"
>;

export interface DueWorkflowSchedulesOptions {
  prisma: SchedulerPrisma;
  providers?: OpenBotWorkflowProviders;
  state?: EngineStateStore;
  now?: Date;
  timezone?: string;
}

export interface DueWorkflowScheduleResult {
  spaceId: string;
  workflowId: string;
  runId: string;
  status: string;
}

function graphOf(value: unknown): WorkflowGraph {
  const graph = value as WorkflowGraph;
  return graph && Array.isArray(graph.nodes) ? graph : { version: 1, nodes: [], edges: [] };
}

export async function runDueWorkflowSchedules(
  options: DueWorkflowSchedulesOptions,
): Promise<DueWorkflowScheduleResult[]> {
  const rows = await options.prisma.automationWorkflow.findMany({
    where: { active: true, triggerKinds: { has: "schedule" } },
    select: {
      id: true,
      spaceId: true,
      name: true,
      graph: true,
      active: true,
      defaultBotId: true,
      timezone: true,
    },
    take: 1000,
  });
  const bySpace = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = bySpace.get(row.spaceId) ?? [];
    list.push(row);
    bySpace.set(row.spaceId, list);
  }
  const state = options.state ?? createPostgresEngineStateStore(options.prisma);
  const results: DueWorkflowScheduleResult[] = [];
  for (const [spaceId, workflows] of bySpace) {
    const engine = createOpenBotWorkflowEngine({
      state,
      prisma: options.prisma,
      providers: options.providers,
      timezone: options.timezone ?? workflows[0]?.timezone ?? "America/Sao_Paulo",
    });
    try {
      const started = await engine.processDueSchedules({
        spaceId,
        workflows: workflows.map((workflow) => ({
          id: workflow.id,
          name: workflow.name,
          graph: graphOf(workflow.graph),
          active: workflow.active,
          defaultBotId: workflow.defaultBotId,
        })),
        now: options.now,
        createRun: async ({ id, triggerNodeId, scheduledFor }) => {
          const run = await createAutomationRun(options.prisma, {
            spaceId,
            workflowId: id,
            triggerNodeId,
            triggerType: "schedule",
            triggerPayload: { scheduledFor },
          });
          return run.id;
        },
      });
      for (const item of started) {
        results.push({
          spaceId,
          workflowId: item.workflowId,
          runId: item.runId,
          status: item.outcome.status,
        });
      }
    } catch {
      // One space failing must not stop the others; the next pass retries.
    }
  }
  return results;
}
