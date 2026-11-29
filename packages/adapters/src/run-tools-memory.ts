import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import {
  encodeKnowledgeProposal,
  HistoryReadInputSchema,
  HistorySearchInputSchema,
  isViewerRole,
  knowledgeProposalPath,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "@althius/contracts";
import { readHistory, searchHistory } from "@althius/db";
import { sharedMemorySaveError } from "./builtin-tools.js";
import { redactConnectorPayload } from "./connector-safety.js";
import { MAX_RECALLED_MEMORIES } from "./history-compaction.js";
import { type IcpGrifoPatch, icpGrifoUpdate } from "./icp-grifo-tools.js";
import { appendMemoryFact } from "./memory-tools.js";
import type { RunContext } from "./run-context.js";
import type { ToolCall, ToolHandlers } from "./run-tool-gate.js";

/** Cross-chat history requires a surviving direct human request in this app thread. */
export function historyMyChatsAllowed(
  run: { trigger: string; threadId: string },
  source: { role: string; threadId: string } | null,
  external: boolean,
): boolean {
  return (
    !external &&
    (run.trigger === "user" || run.trigger === "follow_up") &&
    source?.role === "user" &&
    source.threadId === run.threadId
  );
}

async function readHistoryTool(ctx: RunContext, call: ToolCall) {
  const { deps, run } = ctx;
  const { name, args } = call;
  const crossChat =
    name === "search_history"
      ? args.scope === "my_chats"
      : typeof args.threadId === "string" && args.threadId !== run.threadId;
  // Channel or webhook text claimed mid-turn revokes the grant for the rest of the run.
  const allowMyChats =
    crossChat && ctx.source.myChatsAllowed && !(await ctx.trust.receivedOutsideMessage());
  const scope = {
    spaceId: run.spaceId,
    userId: run.userId,
    threadId: run.threadId,
    botId: run.botId,
    channelId: ctx.source.channelId,
    searchBeforeSeq: ctx.source.historySearchBeforeSeq,
    allowMyChats,
    searchAt: run.createdAt,
  };
  const response =
    name === "search_history"
      ? await searchHistory(deps.prisma, scope, HistorySearchInputSchema.parse(args))
      : await readHistory(deps.prisma, scope, HistoryReadInputSchema.parse(args));
  const redacted = redactConnectorPayload(response, ctx.secrets);
  // Redaction can expand short synthetic credentials; never let Pi clip the JSON.
  if (Buffer.byteLength(JSON.stringify(redacted), "utf8") > 11_000) {
    return call.finish({
      untrusted: true,
      error:
        "Redacted history exceeds the response budget. Retry with limit 1 or a narrower linked run.",
    });
  }
  return call.finish(redacted);
}

/** Memory documents, semantic memory and thread history. */
export const memoryTools: ToolHandlers = {
  async remember(ctx, call) {
    const { deps, runId, bot, thread, context } = ctx;
    const { args } = call;
    const path = String(args.path ?? "").trim() || "MEMORY.md";
    // A fact is added to the document, never replaces it. A concurrent save
    // changes the revision, so re-read and append again.
    for (let attempt = 1; ; attempt += 1) {
      const snapshot = await deps.memory.read({ scope: "bot", botId: bot.id, path }, context);
      const existing = snapshot.documents[0];
      const content = appendMemoryFact(existing?.content ?? "", String(args.content ?? ""));
      if (content === (existing?.content ?? "")) return call.finish({ ok: true });
      try {
        await deps.memory.commit(
          {
            scope: "bot",
            botId: bot.id,
            path,
            content,
            expectedRevision: existing?.revision ?? 0,
            sourceRunId: runId,
            sourceThreadId: thread.id,
          },
          context,
        );
        return call.finish({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message !== MEMORY_REVISION_CONFLICT_ERROR || attempt >= 3) throw error;
      }
    }
  },
  async save_shared_memory(ctx, call) {
    const { deps, runId, thread, context } = ctx;
    const { args } = call;
    const invalid = sharedMemorySaveError(args);
    if (invalid) return call.finish({ error: invalid });
    const path = String(args.path ?? "").trim();
    // The save replaces the whole document. Pass the revision just read so a
    // concurrent edit is rejected instead of overwritten.
    const snapshot = await deps.memory.read({ scope: "user", path }, context);
    const expectedRevision = snapshot.documents[0]?.revision ?? 0;
    try {
      const saved = await deps.memory.commit(
        {
          scope: "user",
          path,
          content: String(args.content ?? ""),
          expectedRevision,
          sourceRunId: runId,
          sourceThreadId: thread.id,
        },
        context,
      );
      return call.finish({ ok: true, path: saved.path, revision: saved.revision });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save shared memory.";
      if (message === MEMORY_REVISION_CONFLICT_ERROR) return call.finish({ error: message });
      throw error;
    }
  },

  async update_icp(ctx, call) {
    const { deps, run, runId, thread, context } = ctx;
    // A Leitor chats with the bot but never changes the ICP, not even through it.
    const member = await deps.prisma.spaceMember.findFirst({
      where: { spaceId: run.spaceId, userId: run.userId },
      select: { role: true },
    });
    if (isViewerRole(member?.role)) {
      return call.finish({ error: "Leitor cannot change the ICP. Ask an Editor or the Dono." });
    }
    const pick = (value: unknown): Record<string, string> | undefined => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
      const out: Record<string, string> = {};
      for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
        if (typeof raw === "string") out[key] = raw.slice(0, 2000);
      }
      return Object.keys(out).length > 0 ? out : undefined;
    };
    const personasRaw = call.args.personas as Record<string, unknown> | undefined;
    const patch: IcpGrifoPatch = {
      ...(pick(call.args.organizacaoAlvo)
        ? { organizacaoAlvo: pick(call.args.organizacaoAlvo) }
        : {}),
      ...(pick(call.args.perfilConsumidor)
        ? { perfilConsumidor: pick(call.args.perfilConsumidor) }
        : {}),
      ...(personasRaw && typeof personasRaw === "object"
        ? {
            personas: {
              ...(pick(personasRaw.champion) ? { champion: pick(personasRaw.champion) } : {}),
              ...(pick(personasRaw.decision_maker)
                ? { decision_maker: pick(personasRaw.decision_maker) }
                : {}),
              ...(pick(personasRaw.influencer) ? { influencer: pick(personasRaw.influencer) } : {}),
            },
          }
        : {}),
    } as IcpGrifoPatch;
    if (Object.keys(patch).length === 0) return call.finish({ error: "send at least one field" });
    const result = await icpGrifoUpdate({
      memory: deps.memory,
      context,
      runId,
      threadId: thread.id,
      patch,
    });
    if (!result.ok) return call.finish({ error: result.error });
    return call.finish({ ok: true, path: result.path, revision: result.revision });
  },

  async propose_knowledge_update(ctx, call) {
    const { deps, runId, thread, context } = ctx;
    const documentId = String(call.args.document ?? "")
      .trim()
      .toLowerCase();
    const content = String(call.args.content ?? "");
    const reason = String(call.args.reason ?? "").trim();
    const def = SPACE_KNOWLEDGE_DOCUMENTS.find((doc) => doc.id === documentId);
    if (!def) {
      return call.finish({
        error:
          "document must be one of: icp, personas, offer, cases, objections, tone, brand, cadence",
      });
    }
    if (!content.trim()) return call.finish({ error: "content is required" });
    if (!reason) return call.finish({ error: "reason is required" });
    if (content.length > 12_000) {
      return call.finish({ error: "content exceeds 12000 characters" });
    }
    const path = knowledgeProposalPath(def);
    const encoded = encodeKnowledgeProposal({ reason, content });
    const snapshot = await deps.memory.read({ scope: "user", path }, context);
    const expectedRevision = snapshot.documents[0]?.revision ?? 0;
    try {
      const saved = await deps.memory.commit(
        {
          scope: "user",
          path,
          content: encoded,
          expectedRevision,
          sourceRunId: runId,
          sourceThreadId: thread.id,
        },
        context,
      );
      return call.finish({
        ok: true,
        path: saved.path,
        revision: saved.revision,
        document: def.id,
        message: "Proposal saved. The user can approve it in Settings → Memory.",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save proposal.";
      if (message === MEMORY_REVISION_CONFLICT_ERROR) return call.finish({ error: message });
      throw error;
    }
  },

  async search_memory(ctx, call) {
    const { deps, bot, context } = ctx;
    const query = String(call.args.query ?? "").trim();
    if (!query) return call.finish({ error: "query is required" });
    const [own, shared] = await Promise.all([
      deps.memory.search({ query, scope: "bot", botId: bot.id }, context),
      deps.memory.search({ query, scope: "user" }, context),
    ]);
    const results = [...own, ...shared].sort((left, right) => right.score - left.score);
    return call.finish({ results: results.slice(0, 8) });
  },
  async recall_memory(ctx, call) {
    const { bot, thread, context } = ctx;
    const { args } = call;
    return ctx.memory.semantic!.recall(
      {
        query: String(args.query ?? ""),
        scope: ctx.memory.scope!,
        botId: bot.id,
        ...(thread.historyCompactedUpToSeq == null
          ? {}
          : { historyGeneration: thread.historyCompactionGeneration }),
        limit: MAX_RECALLED_MEMORIES,
      },
      context,
    );
  },
  search_history: readHistoryTool,
  read_history: readHistoryTool,
  async save_memory(ctx, call) {
    const { bot, context } = ctx;
    const { args } = call;
    return call.finish(
      await ctx.memory.semantic!.save(
        {
          content: String(args.content ?? ""),
          scope: ctx.memory.scope!,
          botId: bot.id,
          source: { kind: "durable" },
        },
        context,
      ),
    );
  },
  async forget_memory(ctx, call) {
    const { bot, context } = ctx;
    const { args } = call;
    if (!ctx.memory.semantic?.forget) {
      return call.finish({
        error: "This memory provider does not support forgetting individual facts.",
      });
    }
    return call.finish(
      await ctx.memory.semantic.forget(
        {
          id: String(args.id ?? ""),
          scope: ctx.memory.scope!,
          botId: bot.id,
          ...(typeof args.entity === "string" && args.entity.trim()
            ? { entity: args.entity.trim() }
            : {}),
          ...(typeof args.reason === "string" && args.reason.trim()
            ? { reason: args.reason.trim() }
            : {}),
        },
        context,
      ),
    );
  },
};
