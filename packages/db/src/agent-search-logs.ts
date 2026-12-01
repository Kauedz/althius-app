import type { Prisma, PrismaClient } from "./generated/prisma/client.js";

export type AgentSearchOutcome = "found" | "discarded" | "empty" | "error";

export interface AgentSearchSnippet {
  url?: string;
  title?: string;
  snippet: string;
  publishedAt?: string | null;
  discardReason?: string;
}

export interface RecordAgentSearchLogInput {
  spaceId: string;
  botId?: string | null;
  threadId?: string | null;
  runId?: string | null;
  accountId?: string | null;
  signalTypeId?: string | null;
  toolName: string;
  query: string;
  strategy?: string | null;
  source?: string | null;
  resultCount: number;
  urlsVisited?: string[];
  snippets?: AgentSearchSnippet[];
  outcome: AgentSearchOutcome;
  discardReason?: string | null;
  usefulFacts?: string[] | Record<string, unknown> | null;
}

export interface QueryAgentSearchLogsInput {
  spaceId: string;
  accountId?: string;
  threadId?: string;
  runId?: string;
  signalTypeId?: string;
  toolName?: string;
  queryContains?: string;
  limit?: number;
}

const MAX_URLS = 20;
const MAX_SNIPPETS = 12;
const MAX_SNIPPET_CHARS = 360;
const MAX_QUERY_CHARS = 500;

function trimText(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function sanitizeUrls(urls?: string[]): string[] {
  if (!Array.isArray(urls)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_URLS) break;
  }
  return out;
}

function sanitizeSnippets(snippets?: AgentSearchSnippet[]): AgentSearchSnippet[] {
  if (!Array.isArray(snippets)) return [];
  return snippets.slice(0, MAX_SNIPPETS).map((item) => ({
    ...(item.url ? { url: item.url.trim().slice(0, 500) } : {}),
    ...(item.title ? { title: item.title.trim().slice(0, 200) } : {}),
    snippet: String(item.snippet ?? "")
      .trim()
      .slice(0, MAX_SNIPPET_CHARS),
    ...(item.publishedAt !== undefined ? { publishedAt: item.publishedAt } : {}),
    ...(item.discardReason ? { discardReason: item.discardReason.trim().slice(0, 120) } : {}),
  }));
}

/**
 * Persists an agent search/fetch/signal audit log entry scoped strictly to `spaceId`.
 * Best-effort safe: callers that treat logging as non-fatal can wrap or catch errors.
 */
export async function recordAgentSearchLog(
  prisma: Pick<PrismaClient, "agentSearchLog">,
  input: RecordAgentSearchLogInput,
) {
  const urlsVisited = sanitizeUrls(input.urlsVisited);
  const snippets = sanitizeSnippets(input.snippets);
  return prisma.agentSearchLog.create({
    data: {
      spaceId: input.spaceId,
      botId: trimText(input.botId, 80),
      threadId: trimText(input.threadId, 80),
      runId: trimText(input.runId, 80),
      accountId: trimText(input.accountId, 80),
      signalTypeId: trimText(input.signalTypeId, 80),
      toolName: input.toolName.trim().slice(0, 80),
      query: input.query.trim().slice(0, MAX_QUERY_CHARS) || "(empty)",
      strategy: trimText(input.strategy, 80),
      source: trimText(input.source, 80),
      resultCount: Math.max(0, Math.floor(input.resultCount)),
      urlsVisited: urlsVisited as unknown as Prisma.InputJsonValue,
      snippets: snippets as unknown as Prisma.InputJsonValue,
      outcome: input.outcome,
      discardReason: trimText(input.discardReason, 240),
      ...(input.usefulFacts != null
        ? { usefulFacts: input.usefulFacts as unknown as Prisma.InputJsonValue }
        : {}),
    },
  });
}

/**
 * Queries persisted search audit logs for a workspace (`spaceId`), newest first.
 */
export async function queryAgentSearchLogs(
  prisma: Pick<PrismaClient, "agentSearchLog">,
  input: QueryAgentSearchLogsInput,
) {
  const take =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(50, Math.floor(input.limit)))
      : 20;
  const rows = await prisma.agentSearchLog.findMany({
    where: {
      spaceId: input.spaceId,
      ...(input.accountId?.trim() ? { accountId: input.accountId.trim() } : {}),
      ...(input.threadId?.trim() ? { threadId: input.threadId.trim() } : {}),
      ...(input.runId?.trim() ? { runId: input.runId.trim() } : {}),
      ...(input.signalTypeId?.trim() ? { signalTypeId: input.signalTypeId.trim() } : {}),
      ...(input.toolName?.trim() ? { toolName: input.toolName.trim() } : {}),
      ...(input.queryContains?.trim()
        ? { query: { contains: input.queryContains.trim(), mode: "insensitive" } }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });

  return rows.map((row) => ({
    id: row.id,
    toolName: row.toolName,
    query: row.query,
    strategy: row.strategy,
    source: row.source,
    accountId: row.accountId,
    signalTypeId: row.signalTypeId,
    threadId: row.threadId,
    runId: row.runId,
    resultCount: row.resultCount,
    urlsVisited: Array.isArray(row.urlsVisited) ? (row.urlsVisited as string[]) : [],
    snippets: Array.isArray(row.snippets) ? (row.snippets as unknown as AgentSearchSnippet[]) : [],
    outcome: row.outcome as AgentSearchOutcome,
    discardReason: row.discardReason,
    usefulFacts: row.usefulFacts,
    createdAt: row.createdAt.toISOString(),
  }));
}
