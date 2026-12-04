import type {
  AgentHomeStore,
  AgentRuntime,
  ArtifactStore,
  BackgroundJobExecution,
  BackgroundJobHandlers,
  JobPublisher,
  MessagingSurface,
  PaymentWalletProvider,
  SandboxProvider,
  SecretStore,
} from "@althius/adapter-kit";
import { messagingDeliverJob } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import type { PrismaClient, ThreadEvents } from "@althius/db";
import { runAsSystem, runAsTenant } from "@althius/db";
import { getLogger } from "@althius/logging";
import { DISCOVERY_VIEW } from "./account-tools.js";
import { runCallIntelligenceJob } from "./call-intelligence.js";
import { settleCallRequest } from "./call-request.js";
import type { CloudAgentConnection } from "./cloud-agent-factory.js";
import { pollCloudAgent } from "./cloud-agent-poll.js";
import { advanceOnboardingStep } from "./company-profile-tools.js";
import { expireComputerControl } from "./computer-control.js";
import { scheduleComputerSleep, sleepComputerIfIdle } from "./computer-idle.js";
import { performComputerUpdate } from "./computer-update.js";
import type { DiscoverySearchDeps } from "./discovery-search-tool.js";
import { discoverySearch } from "./discovery-search-tool.js";
import type { createRunExecutor } from "./executor.js";
import type { ExpoPushProvider } from "./expo-push.js";
import { compactHistory } from "./history-compaction.js";
import type { MatrixClient } from "./matrix/client.js";
import type { MemoryProviderResolver } from "./memory-provider-factory.js";
import { reviewThreadMemory } from "./memory-review.js";
import { deliverMessagingOutbound, mirrorMessagingOutbound } from "./messaging-delivery.js";
import { pollPurchase } from "./purchase-poll.js";
import { isUniqueViolation, publishMessage } from "./run-messages.js";
import { expireTaughtSkillTeaching } from "./teaching-session.js";

type Tenant = { spaceId: string; userId: string };

/**
 * A job that acts for one run, routine, computer, skill, thread, cloud agent or purchase runs
 * as that row's tenant, so row-level security keeps it, and every tool it runs, in
 * the owner's Space even where a query forgets to filter. The owner comes from one
 * narrow system read; when the row is gone there is nothing left to act on.
 */
function asOwner<Key, P extends Key>(
  owner: (payload: Key) => Promise<Tenant | null>,
  handler: (payload: P, execution?: BackgroundJobExecution) => Promise<void>,
): (payload: P, execution?: BackgroundJobExecution) => Promise<void> {
  return async (payload, execution) => {
    const tenant = await runAsSystem("find the tenant a background job acts for", () =>
      owner(payload),
    );
    if (tenant) await runAsTenant(tenant, () => handler(payload, execution));
  };
}

const OWNER = { spaceId: true, userId: true } as const;

/** One line per company a search brought, so the person sees them in the chat and not only in another screen. */
function companyLines(
  companies: ReadonlyArray<{ name: string; city?: string; state?: string; industry?: string }>,
): string {
  return companies
    .slice(0, 10)
    .map((company) => {
      const place = [company.city, company.state].filter(Boolean).join("/");
      const detail = [place, company.industry].filter(Boolean).join(" · ");
      return `- ${company.name}${detail ? ` (${detail})` : ""}`;
    })
    .join("\n");
}

/** What closes the message of the first companies, so the person knows how to go on without knowing what to type. */
const CONTINUE_ONBOARDING = 'Quando quiser seguir, é só responder "continuar".';
export function createBackgroundJobHandlers(deps: {
  executor: ReturnType<typeof createRunExecutor>;
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  home: AgentHomeStore;
  artifacts: ArtifactStore;
  jobs: JobPublisher;
  events: ThreadEvents;
  workerId: string;
  runtime: AgentRuntime;
  secretStore: SecretStore;
  memoryProviders: MemoryProviderResolver;
  deploymentModelKey?: string;
  deploymentModelConfigured?: boolean;
  messaging?: MessagingSurface;
  cloudAgent?: CloudAgentConnection | null;
  paymentWallet?: PaymentWalletProvider | null;
  notifications?: ExpoPushProvider;
  discovery?: Omit<DiscoverySearchDeps, "prisma">;
  matrix?: Pick<MatrixClient, "downloadMedia">;
  voiceServerUrl?: string;
  mcpAllowPrivateEndpoint?: boolean;
  onAccountChange?: (spaceId: string) => Promise<void>;
}): BackgroundJobHandlers {
  const messagingDeps = deps.messaging
    ? {
        prisma: deps.prisma,
        messaging: deps.messaging,
        events: deps.events,
        jobs: deps.jobs,
        artifacts: deps.artifacts,
      }
    : undefined;
  // The outbox holds every Space's pending sends, so draining it is cross-tenant.
  const drainMessaging = async () => {
    if (!messagingDeps) return;
    await runAsSystem("drain the messaging outbox across Spaces", () =>
      deliverMessagingOutbound(
        messagingDeps,
        {},
        {
          operationId: "messaging.deliver:drain",
          traceId: "messaging.deliver:drain",
          spaceId: "",
          userId: "",
          signal: new AbortController().signal,
        },
      ),
    );
  };
  const run = ({ runId }: { runId: string }) =>
    deps.prisma.run.findUnique({ where: { id: runId }, select: OWNER });
  const routine = ({ routineId }: { routineId: string }) =>
    deps.prisma.routine.findUnique({ where: { id: routineId }, select: OWNER });
  const computer = ({ computerId }: { computerId: string }) =>
    deps.prisma.computer.findUnique({ where: { id: computerId }, select: OWNER });
  const thread = ({ threadId }: { threadId: string }) =>
    deps.prisma.thread.findUnique({ where: { id: threadId }, select: OWNER });
  const skill = ({ skillId }: { skillId: string }) =>
    deps.prisma.taughtSkill.findUnique({ where: { id: skillId }, select: OWNER });
  const cloudAgent = ({ agentId }: { agentId: string }) =>
    deps.prisma.cloudAgent.findUnique({ where: { id: agentId }, select: OWNER });
  const purchase = ({ purchaseId }: { purchaseId: string }) =>
    deps.prisma.purchase.findUnique({ where: { id: purchaseId }, select: OWNER });
  const updatedComputer = async ({ updateId }: { updateId: string }) =>
    (
      await deps.prisma.computerUpdate.findUnique({
        where: { id: updateId },
        select: { computer: { select: OWNER } },
      })
    )?.computer ?? null;

  return {
    "run.continue": asOwner(run, async (payload, execution) => {
      if (execution)
        await deps.executor.continueRun(payload.runId, deps.workerId, execution.onRunStarted);
      else await deps.executor.continueRun(payload.runId, deps.workerId);
      // Automatic messaging mirror: once the run's bot messages are durable,
      // copy them into the outbox. Never let mirror failures fail the run.
      if (messagingDeps) {
        await mirrorMessagingOutbound(messagingDeps, payload.runId);
        await deps.jobs.enqueue(messagingDeliverJob()).catch(async (error) => {
          getLogger().error("messaging.deliver enqueue error", error);
          await drainMessaging();
        });
      }
    }),
    "discovery.search": asOwner(run, async (payload) => {
      if (!deps.discovery?.provider) return;
      const row = await deps.prisma.run.findUnique({
        where: { id: payload.runId },
        select: {
          id: true,
          spaceId: true,
          threadId: true,
          botId: true,
          userId: true,
          trigger: true,
          status: true,
          bot: { select: { spawnKey: true } },
        },
      });
      if (!row) return;
      // The answer is the search's mark of done: a retry that finds it stops, so neither the search nor its credits
      // are repeated. A retry before it holds the same credits through the same key.
      const clientNonce = `discovery.search:${payload.runId}:${payload.callId}`;
      const answered = await deps.prisma.message.findFirst({
        where: { threadId: row.threadId, clientNonce },
        select: { id: true },
      });
      if (answered) return;
      const result = await discoverySearch(
        { prisma: deps.prisma, ...deps.discovery },
        {
          ...payload.args,
          spaceId: row.spaceId,
          userId: row.userId ?? undefined,
          botId: row.botId,
          exactCount: Number(payload.args.exactCount ?? 10),
          idempotencyKey: `${payload.runId}:${payload.callId}`,
        },
      );
      const roundId = payload.args.savedSearchId ?? payload.args.roundId;
      // The person who is in the guided onboarding sees the first companies here and goes on from them: the step
      // closes with the search, not with a turn of the bot that has long ended.
      const onboarding =
        result.ok && result.found > 0 && row.userId && row.bot
          ? await advanceOnboardingStep({
              prisma: deps.prisma as unknown as Parameters<
                typeof advanceOnboardingStep
              >[0]["prisma"],
              bot: row.bot,
              spaceId: row.spaceId,
              userId: row.userId,
              step: "discovery",
            })
          : false;
      const blocks: MessageBlock[] =
        result.ok && roundId && result.found > 0
          ? [{ kind: "discovery_results" as const, roundId: String(roundId), since: payload.since }]
          : [
              {
                kind: "text" as const,
                text: result.ok
                  ? [
                      result.found > 0
                        ? `A busca terminou e encontrou ${result.found} ${result.found === 1 ? "empresa" : "empresas"}:\n${companyLines(result.companies)}`
                        : "A busca terminou e não encontrou novas empresas.",
                      result.warning
                        ? "Atenção: o cargo combina pouco com o CNAE escolhido, então parte delas pode não ter a vaga."
                        : undefined,
                      `Veja em [Descoberta](${DISCOVERY_VIEW}).`,
                    ]
                      .filter(Boolean)
                      .join("\n\n")
                  : "A busca não pôde ser concluída. Tente novamente em instantes.",
              },
            ];
      // While the Orbe is still in its turn it carries on by itself; the line is for when that turn has ended.
      const orbeStillWorking = row.status === "running" || row.status === "leased";
      if (onboarding && !orbeStillWorking) blocks.push({ kind: "text", text: CONTINUE_ONBOARDING });
      try {
        await publishMessage(deps, row, "bot", blocks, undefined, clientNonce);
      } catch (error) {
        // Another delivery of the same job answered first.
        if (!isUniqueViolation(error)) throw error;
      }
    }),
    "messaging.credential-cleanup": async ({ installationId, ref }) => {
      await runAsSystem("clean up a retired messaging credential", async () => {
        const installation = await deps.prisma.messagingInstallation.findUnique({
          where: { id: installationId },
          select: { ciphertext: true },
        });
        if (installation?.ciphertext === ref) return;
        await deps.secretStore.delete(ref, {
          recordId: installationId,
          signal: AbortSignal.timeout(10_000),
        });
      });
    },
    "messaging.deliver": async ({ runId }) => {
      if (runId && messagingDeps) {
        await asOwner(run, () => mirrorMessagingOutbound(messagingDeps, runId))({ runId });
      }
      await drainMessaging();
    },
    "routine.wakeup": asOwner(routine, async (payload) => {
      await deps.executor.wakeRoutine(payload.routineId, payload.scheduledFor);
    }),
    "routine.retry": asOwner(run, async (payload) => {
      await deps.executor.retryRoutineRun(payload.runId);
    }),
    "computer.update": asOwner(updatedComputer, async ({ updateId }) => {
      await performComputerUpdate(deps, updateId);
    }),
    "computer.sleep": asOwner(computer, async (payload) => {
      await sleepComputerIfIdle(deps, payload.computerId);
    }),
    "computer.control-expire": asOwner(computer, async (payload) => {
      if (await expireComputerControl(deps, payload.computerId, payload.leaseId)) {
        scheduleComputerSleep(deps.jobs, payload.computerId);
      }
    }),
    "skill.teaching-expire": asOwner(skill, async (payload) => {
      await expireTaughtSkillTeaching(deps, payload.skillId);
    }),
    "call.expire": asOwner(thread, async (payload) => {
      await settleCallRequest(deps, { ...payload, from: ["ringing"], status: "missed" });
    }),
    "call.analyze": async (payload) => {
      await runCallIntelligenceJob(
        {
          prisma: deps.prisma,
          runtime: deps.runtime,
          secretStore: deps.secretStore,
          artifacts: deps.artifacts,
          matrix: deps.matrix,
          voiceServerUrl: deps.voiceServerUrl,
          mcpAllowPrivateEndpoint: deps.mcpAllowPrivateEndpoint,
          onAccountChange: deps.onAccountChange,
        },
        payload.interactionId,
      );
    },
    "cloud_agent.poll": asOwner(cloudAgent, async (payload) => {
      await pollCloudAgent(
        { prisma: deps.prisma, jobs: deps.jobs, events: deps.events, cloudAgent: deps.cloudAgent },
        payload,
      );
    }),
    "purchase.poll": asOwner(purchase, async (payload) => {
      await pollPurchase(
        {
          prisma: deps.prisma,
          secretStore: deps.secretStore,
          jobs: deps.jobs,
          paymentWallet: deps.paymentWallet,
        },
        payload,
      );
    }),
    // A receipt belongs to a device's push token, not to a Space.
    "push.receipt": async (payload) => {
      await runAsSystem("check a push receipt", () => deps.notifications?.checkReceipt(payload));
    },
    "memory.review": asOwner(thread, async (payload) => {
      await reviewThreadMemory(
        {
          prisma: deps.prisma,
          runtime: deps.runtime,
          deploymentModelKey: deps.deploymentModelKey,
          deploymentModelConfigured: deps.deploymentModelConfigured,
          ...(deps.executor.resolveModel ? { resolveModel: deps.executor.resolveModel } : {}),
        },
        payload.threadId,
      );
    }),
    "history.compact": asOwner(thread, async (payload) => {
      // Retrieval policies use stored context without paid message-count compaction.
      // Skip legacy backlog work after a policy change.
      if (deps.executor.contextStrategy && deps.executor.contextStrategy !== "current") return;
      await compactHistory(
        {
          prisma: deps.prisma,
          runtime: deps.runtime,
          jobs: deps.jobs,
          memoryProviders: deps.memoryProviders,
          deploymentModelKey: deps.deploymentModelKey,
          deploymentModelConfigured: deps.deploymentModelConfigured,
          ...(deps.executor.resolveModel ? { resolveModel: deps.executor.resolveModel } : {}),
        },
        payload.threadId,
      );
    }),
  };
}
