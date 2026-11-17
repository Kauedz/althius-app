import { normalizedHttpUrl } from "@althius/core/egress";
import { executeCloudAgentTool } from "./cloud-agent-service.js";
import { collectLogIds } from "./composio-connector.js";
import { connectApp } from "./connect-app.js";
import { enrichWithCredits, platformCreditsOf } from "./enrichment-credits.js";
import { addMcpServerFromTool } from "./mcp-server-tool.js";
import type { RunContext } from "./run-context.js";
import { runScopedToolExecutionId } from "./run-effects.js";
import { flushProgress, publishMidTurnNarration, showNarrationStatus } from "./run-progress.js";
import type { ToolCall, ToolHandlers } from "./run-tool-gate.js";
import { webFetchFromTool, webSearchFromTool } from "./web-tools.js";

export async function cloudAgentTool(ctx: RunContext, call: ToolCall) {
  const { deps, run, bot, context } = ctx;
  const { name, args, effectKey } = call;
  return call.finish(
    await executeCloudAgentTool(
      { ...deps, cloudAgent: ctx.providers.cloudAgent },
      { ...context, operationId: effectKey, botId: bot.id },
      run,
      name,
      args,
    ),
  );
}

function resolveConnectorMediaArgs(args: Record<string, unknown>): Record<string, unknown> {
  const baseUrl = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) return args;
  const rewrite = (value: unknown): unknown => {
    if (typeof value === "string") {
      const m = /^(?:artifact:\/\/|attachments\/)([a-zA-Z0-9_-]{8,})(?:\.[a-z0-9]+)?$/i.exec(
        value.trim(),
      );
      if (m?.[1]) return `${baseUrl}/api/artifacts/${m[1]}`;
      return value;
    }
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, rewrite(v)]),
      );
    }
    return value;
  };
  return rewrite(args) as Record<string, unknown>;
}

export async function connectorTool(ctx: RunContext, call: ToolCall) {
  const { deps, run, bot, thread, context } = ctx;
  const { name, args, effectKey, connectorCall } = call;
  const resolvedArgs = resolveConnectorMediaArgs(args);
  if (deps.connector) {
    let result: unknown = { error: `unknown tool ${name}` };
    for await (const event of deps.connector.execute(
      { ...connectorCall, tool: name, args: resolvedArgs, executionId: effectKey },
      context,
    )) {
      if (event.type === "result") {
        result = event.data;
        const logIds = collectLogIds(event.data);
        for (const logId of logIds) {
          await deps.events.append({
            spaceId: run.spaceId,
            threadId: thread.id,
            botId: bot.id,
            runId: run.id,
            type: "effect.recorded",
            payload: { tool: name, logId },
          });
        }
      }
      if (event.type === "error") {
        result = { error: event.message };
        for (const logId of event.logIds ?? []) {
          await deps.events.append({
            spaceId: run.spaceId,
            threadId: thread.id,
            botId: bot.id,
            runId: run.id,
            type: "effect.recorded",
            payload: { tool: name, logId },
          });
        }
      }
    }
    return call.finish(result);
  }
  return call.finish({ error: `unknown tool ${name}` });
}

/** How many searches and how many page reads one run may make: past it, the bot answers with what it has. */
export const WEB_CALLS_PER_RUN = 12;
const webCalls = new WeakMap<object, { search: number; fetch: number }>();

/** Counts one web call of the run and says whether it is past the run's share. */
export function overWebBudget(state: object, kind: "search" | "fetch"): boolean {
  const used = webCalls.get(state) ?? { search: 0, fetch: 0 };
  used[kind] += 1;
  webCalls.set(state, used);
  return used[kind] > WEB_CALLS_PER_RUN;
}

const WEB_BUDGET_SPENT = {
  error: "The limit of web lookups for this answer was reached.",
  stop: true,
  guidance:
    "Answer now with what you already have, and say plainly what is still missing. Do not try again with other words. To bring new companies, call discovery_search once instead.",
} as const;

/** Web, cloud agents, MCP servers, app connections and connector tools. */
export const integrationTools: ToolHandlers = {
  async web_search(ctx, call) {
    const { context } = ctx;
    const { args } = call;
    if (overWebBudget(ctx.state, "search")) return call.finish({ ...WEB_BUDGET_SPENT });
    const found = await webSearchFromTool(ctx.providers.web, context, args);
    // A result's exact URL was chosen by the search index, not by text in this run.
    for (const hit of ("results" in found && found.results) || []) {
      const url = normalizedHttpUrl(hit.url);
      if (url) ctx.trust.searchResultUrls.add(url);
    }
    return call.finish(found);
  },
  async enrich(ctx, call) {
    if (!ctx.providers.enrichment) return call.finish({ error: "Lookup is not set up." });
    return call.finish(
      await enrichWithCredits({
        provider: ctx.providers.enrichment,
        credits: platformCreditsOf(ctx.deps.prisma),
        context: ctx.context,
        botId: ctx.bot.id,
        runId: ctx.runId,
        effectKey: call.effectKey,
        args: call.args,
      }),
    );
  },
  async web_fetch(ctx, call) {
    const { context } = ctx;
    const { args } = call;
    if (overWebBudget(ctx.state, "fetch")) return call.finish({ ...WEB_BUDGET_SPENT });
    return call.finish(await webFetchFromTool(ctx.providers.web, context, args));
  },
  async add_mcp_server(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args, executionId } = call;
    return call.finish(await addMcpServerFromTool(deps, run, bot.id, args, executionId));
  },
  async connect_app(ctx, call) {
    const { deps, run, runId, context } = ctx;
    const { args, executionId, applied } = call;
    await flushProgress(ctx);
    await showNarrationStatus(ctx, await publishMidTurnNarration(ctx, true));
    return call.finish(
      await connectApp(
        deps,
        deps.connectors?.managedProviders?.() ?? [],
        context,
        run,
        args.app,
        applied?.effect.id ?? runScopedToolExecutionId(runId, executionId),
      ),
    );
  },
};
