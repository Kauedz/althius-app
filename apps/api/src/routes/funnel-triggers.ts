import type { AgentRuntime } from "@althius/adapter-kit";
import {
  PiAgentRuntime,
  resolvePiSessionRoot,
  rewriteFunnelPromptWithClientModel,
} from "@althius/adapters";
import {
  activateAutopilotKillSwitch,
  getFunnelSpaceConfig,
  listAccountPendingSuggestions,
  listFunnelTriggerRuns,
  upsertFunnelSpaceConfig,
} from "@althius/db";
import type { RouterContext } from "./context.js";

export function funnelTriggersRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  let lazyRuntime: AgentRuntime | undefined;
  const promptRuntime = (): AgentRuntime | undefined => {
    if (deps.funnelPromptRuntime) return deps.funnelPromptRuntime;
    if (deps.env.agentRuntime === "scripted") return undefined;
    if (!lazyRuntime) {
      lazyRuntime = new PiAgentRuntime({
        sessionRoot: resolvePiSessionRoot(deps.dataDir),
      });
    }
    return lazyRuntime;
  };

  return {
    funnelTriggers: {
      config: authed.funnelTriggers.config.handler(({ context }) =>
        getFunnelSpaceConfig(deps.prisma, context.actor.spaceId),
      ),
      updateConfig: authed.funnelTriggers.updateConfig.handler(({ context, input }) =>
        upsertFunnelSpaceConfig(deps.prisma, context.actor.spaceId, input, {
          userId: context.actor.userId,
        }),
      ),
      killAutopilot: authed.funnelTriggers.killAutopilot.handler(async ({ context }) => {
        const updated = await activateAutopilotKillSwitch(
          deps.prisma,
          context.actor.spaceId,
          context.actor.userId,
        );
        await deps.accountEvents?.notify(context.actor.spaceId).catch(() => undefined);
        return updated;
      }),
      runs: authed.funnelTriggers.runs.handler(({ context, input }) =>
        listFunnelTriggerRuns(deps.prisma, context.actor.spaceId, input ?? {}),
      ),
      accountSuggestions: authed.funnelTriggers.accountSuggestions.handler(({ context, input }) =>
        listAccountPendingSuggestions(
          deps.prisma,
          context.actor.spaceId,
          input.accountId,
          context.actor.userId,
        ),
      ),
      rewritePrompt: authed.funnelTriggers.rewritePrompt.handler(({ context, input }) =>
        rewriteFunnelPromptWithClientModel(
          {
            prisma: deps.prisma,
            secretStore: deps.secrets,
            mcpAllowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint,
            runtime: promptRuntime(),
          },
          { userId: context.actor.userId, spaceId: context.actor.spaceId },
          input,
        ),
      ),
    },
  };
}
