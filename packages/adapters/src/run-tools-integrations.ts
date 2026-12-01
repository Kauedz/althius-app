import path from "node:path";
import type { ConnectorMediaResolver, ResolvedConnectorAttachment } from "@althius/adapter-kit";
import { ATTACHMENT_MAX_BYTES } from "@althius/contracts";
import { attachmentExtensionForMimeType, inferAttachmentMimeType } from "@althius/core";
import { normalizedHttpUrl } from "@althius/core/egress";
import { parseArtifactRef } from "@althius/core/node/artifact-url";
import { recordAgentSearchLog } from "@althius/db";
import { executeCloudAgentTool } from "./cloud-agent-service.js";
import { COMPOSIO_MULTI_EXECUTE_TOOL } from "./composio-batch.js";
import { collectLogIds } from "./composio-connector.js";
import { resolveBotUploadPath } from "./computer-support.js";
import { connectApp } from "./connect-app.js";
import { enrichWithCredits, platformCreditsOf } from "./enrichment-credits.js";
import { addMcpServerFromTool } from "./mcp-server-tool.js";
import type { RunContext } from "./run-context.js";
import { runScopedToolExecutionId } from "./run-effects.js";
import { flushProgress, publishMidTurnNarration, showNarrationStatus } from "./run-progress.js";
import type { ToolCall, ToolHandlers } from "./run-tool-gate.js";
import { BUILTIN_AGENT_TOOL_NAMES } from "./run-tool-selection.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";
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

function collectReferencedArtifactIds(value: unknown, ids = new Set<string>()): string[] {
  if (typeof value === "string") {
    const id = parseArtifactRef(value);
    if (id) ids.add(id);
    return [...ids];
  }
  if (Array.isArray(value)) {
    for (const item of value) collectReferencedArtifactIds(item, ids);
    return [...ids];
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      collectReferencedArtifactIds(nested, ids);
    }
  }
  return [...ids];
}

function rewriteArtifactUrls(
  value: unknown,
  signArtifactUrl: (artifactId: string) => string | undefined,
): unknown {
  if (typeof value === "string") {
    const id = parseArtifactRef(value);
    if (!id) return value;
    return signArtifactUrl(id) ?? value;
  }
  if (Array.isArray(value)) return value.map((item) => rewriteArtifactUrls(item, signArtifactUrl));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        rewriteArtifactUrls(v, signArtifactUrl),
      ]),
    );
  }
  return value;
}

function misplacedBuiltinInMultiExecute(
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  if (toolName !== COMPOSIO_MULTI_EXECUTE_TOOL || !Array.isArray(args.tools)) return undefined;
  for (const entry of args.tools) {
    if (!entry || typeof entry !== "object") continue;
    const rawSlug = (entry as { tool_slug?: unknown }).tool_slug;
    const slug = typeof rawSlug === "string" ? rawSlug.trim() : "";
    if (!slug) continue;
    const match = BUILTIN_AGENT_TOOL_NAMES.has(slug)
      ? slug
      : BUILTIN_AGENT_TOOL_NAMES.has(slug.toLowerCase())
        ? slug.toLowerCase()
        : undefined;
    if (match) return match;
  }
  return undefined;
}

const WORKSPACE_MEDIA_KEY =
  /(?:url|uri|link|file|image|photo|video|audio|media|attachment|document|path|s3key)/i;

function isCandidateWorkspaceFileRef(value: string, fieldKey?: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512 || /[\r\n]/.test(trimmed)) return false;
  if (/^(?:https?:|data:|mailto:|artifact:\/\/)/i.test(trimmed)) return false;
  if (parseArtifactRef(trimmed)) return false;
  if (trimmed.split(/[\\/]/).some((segment) => segment === "..")) return false;
  if (!inferAttachmentMimeType(trimmed)) return false;
  return Boolean(
    trimmed.includes("/") ||
      trimmed.includes("\\") ||
      (fieldKey && WORKSPACE_MEDIA_KEY.test(fieldKey)),
  );
}

function collectCandidateWorkspaceRefs(
  value: unknown,
  fieldKey?: string,
  refs = new Set<string>(),
): string[] {
  if (typeof value === "string") {
    if (isCandidateWorkspaceFileRef(value, fieldKey)) refs.add(value);
    return [...refs];
  }
  if (Array.isArray(value)) {
    for (const item of value) collectCandidateWorkspaceRefs(item, fieldKey, refs);
    return [...refs];
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      collectCandidateWorkspaceRefs(nested, key, refs);
    }
  }
  return [...refs];
}

function replacePromotedRefs(value: unknown, promotedByRaw: Map<string, string>): unknown {
  if (typeof value === "string") return promotedByRaw.get(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => replacePromotedRefs(item, promotedByRaw));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        replacePromotedRefs(v, promotedByRaw),
      ]),
    );
  }
  return value;
}

type PromotedArtifact = {
  id: string;
  ref: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
};

async function promoteWorkspaceMediaArgs(
  ctx: RunContext,
  call: ToolCall,
): Promise<{ args: Record<string, unknown>; promoted: Map<string, PromotedArtifact> }> {
  const { deps, run, bot, thread, context } = ctx;
  const promoted = new Map<string, PromotedArtifact>();
  const candidates = collectCandidateWorkspaceRefs(call.args);
  if (
    candidates.length === 0 ||
    !deps.artifacts ||
    !deps.sandbox ||
    typeof ctx.computer?.get !== "function"
  ) {
    return { args: call.args, promoted };
  }
  const computer = await ctx.computer.get("tool", call.name);
  const promotedByRaw = new Map<string, string>();
  let index = 0;
  for (const raw of candidates) {
    const normalized = raw
      .trim()
      .replace(/^(?:\.[\\/])+/, "")
      .replace(/\\/g, "/");
    let storedPath: string;
    try {
      storedPath = resolveBotUploadPath(ctx.computer.mode, bot.id, normalized);
    } catch {
      continue;
    }
    const baseName = path.posix.basename(storedPath);
    const mimeType = inferAttachmentMimeType(baseName);
    if (!mimeType) continue;
    let bytes: Uint8Array;
    try {
      bytes = await deps.sandbox.readFile(computer, storedPath, context, {
        maxBytes: deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES,
      });
    } catch {
      continue;
    }
    const attached = await attachWorkspaceFileToThread(
      {
        prisma: deps.prisma,
        artifacts: deps.artifacts,
        maxUploadSizeBytes: deps.maxUploadSizeBytes,
      },
      {
        spaceId: run.spaceId,
        userId: run.userId,
        botId: bot.id,
        groupId: thread.groupId ?? undefined,
        runId: run.id,
        filePath: baseName,
        bytes,
        operationId: `${call.effectKey}:workspace-media:${index}`,
      },
    );
    index += 1;
    const ref = `attachments/${attached.artifactId}${attachmentExtensionForMimeType(mimeType)}`;
    promotedByRaw.set(raw, ref);
    promoted.set(attached.artifactId, {
      id: attached.artifactId,
      ref,
      name: baseName,
      mimeType,
      bytes,
    });
  }
  if (promotedByRaw.size === 0) return { args: call.args, promoted };
  return {
    args: replacePromotedRefs(call.args, promotedByRaw) as Record<string, unknown>,
    promoted,
  };
}

async function prepareConnectorCallArgs(
  ctx: RunContext,
  call: ToolCall,
): Promise<Record<string, unknown>> {
  const { deps, run, context } = ctx;
  const { name, effectKey, connectorCall } = call;
  const { args, promoted } = await promoteWorkspaceMediaArgs(ctx, call);
  const referencedIds = collectReferencedArtifactIds(args);
  if (referencedIds.length === 0) return args;

  const missingDbIds = referencedIds.filter((id) => !promoted.has(id));
  const ownedRows =
    missingDbIds.length > 0 && deps.prisma?.artifact
      ? await deps.prisma.artifact.findMany({
          where: { id: { in: missingDbIds }, spaceId: run.spaceId, userId: run.userId },
          select: { id: true, name: true, mimeType: true, storageKey: true },
        })
      : [];
  const ownedById = new Map(ownedRows.map((row) => [row.id, row]));

  const media: ConnectorMediaResolver = {
    async readAttachment(ref): Promise<ResolvedConnectorAttachment | undefined> {
      const artifactId = parseArtifactRef(ref);
      if (!artifactId) return undefined;
      const inMemory = promoted.get(artifactId);
      if (inMemory) {
        return { name: inMemory.name, mimeType: inMemory.mimeType, bytes: inMemory.bytes };
      }
      const row = ownedById.get(artifactId);
      if (!row || !deps.artifacts) return undefined;
      const bytes = await deps.artifacts.get(row.storageKey, context);
      return { name: row.name, mimeType: row.mimeType, bytes };
    },
    signArtifactUrl(artifactId, options) {
      if (!promoted.has(artifactId) && !ownedById.has(artifactId)) return undefined;
      return deps.artifactMediaUrl?.(artifactId, options);
    },
  };

  if (deps.connector?.prepareCallMedia) {
    const prepared = await deps.connector.prepareCallMedia(
      { ...connectorCall, tool: name, args, executionId: effectKey },
      media,
      context,
    );
    if (prepared) return prepared;
  }
  return rewriteArtifactUrls(args, (id) => media.signArtifactUrl?.(id)) as Record<string, unknown>;
}

export async function connectorTool(ctx: RunContext, call: ToolCall) {
  const { deps, run, bot, thread, context } = ctx;
  const { name, args, effectKey, connectorCall } = call;
  const builtinMisuse = misplacedBuiltinInMultiExecute(name, args);
  if (builtinMisuse) {
    return call.finish({
      error: `"${builtinMisuse}" is a built-in Althius tool, not a Composio connector tool. Call "${builtinMisuse}" directly instead of passing it inside COMPOSIO_MULTI_EXECUTE_TOOL.`,
    });
  }
  let resolvedArgs: Record<string, unknown>;
  try {
    resolvedArgs = await prepareConnectorCallArgs(ctx, call);
  } catch (error) {
    return call.finish({
      error: error instanceof Error ? error.message : "Could not prepare attached media.",
    });
  }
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
    const hits = (
      "results" in found && Array.isArray(found.results) ? found.results : []
    ) as Array<{
      url?: string;
      title?: string;
      snippet?: string;
    }>;
    for (const hit of hits) {
      const url = normalizedHttpUrl(hit.url ?? "");
      if (url) ctx.trust.searchResultUrls.add(url);
    }
    if (typeof ctx.deps.prisma.agentSearchLog?.create === "function") {
      const query = String(args.query ?? "").trim();
      const hasError = "error" in found && Boolean(found.error);
      await recordAgentSearchLog(ctx.deps.prisma, {
        spaceId: ctx.run.spaceId,
        botId: ctx.bot.id,
        threadId: ctx.run.threadId,
        runId: ctx.runId,
        toolName: "web_search",
        query: query || "(web_search)",
        source: "web_search",
        resultCount: hits.length,
        urlsVisited: hits.map((h) => h.url ?? "").filter(Boolean),
        snippets: hits.map((h) => ({
          ...(h.url ? { url: h.url } : {}),
          ...(h.title ? { title: h.title } : {}),
          snippet: h.snippet ?? "",
        })),
        outcome: hasError ? "error" : hits.length > 0 ? "found" : "empty",
        discardReason: hasError ? String(found.error) : null,
      }).catch(() => undefined);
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
    const fetched = await webFetchFromTool(ctx.providers.web, context, args);
    if (typeof ctx.deps.prisma.agentSearchLog?.create === "function") {
      const url = String(args.url ?? "").trim();
      const hasError = "error" in fetched && Boolean(fetched.error);
      const textBody =
        "text" in fetched && typeof fetched.text === "string"
          ? fetched.text.slice(0, 360)
          : "content" in fetched && typeof fetched.content === "string"
            ? fetched.content.slice(0, 360)
            : "";
      await recordAgentSearchLog(ctx.deps.prisma, {
        spaceId: ctx.run.spaceId,
        botId: ctx.bot.id,
        threadId: ctx.run.threadId,
        runId: ctx.runId,
        toolName: "web_fetch",
        query: url || "(web_fetch)",
        source: "web_fetch",
        resultCount: hasError ? 0 : 1,
        urlsVisited: url ? [url] : [],
        snippets: textBody ? [{ ...(url ? { url } : {}), snippet: textBody }] : [],
        outcome: hasError ? "error" : textBody ? "found" : "empty",
        discardReason: hasError ? String(fetched.error) : null,
      }).catch(() => undefined);
    }
    return call.finish(fetched);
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
