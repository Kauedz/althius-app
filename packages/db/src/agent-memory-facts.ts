import type { PrismaClient } from "./generated/prisma/client.js";

export const AGENT_MEMORY_SCOPES = ["workspace", "account", "user", "bot"] as const;
export type AgentMemoryScope = (typeof AGENT_MEMORY_SCOPES)[number];

export const AGENT_MEMORY_CATEGORIES = [
  "preference",
  "fact",
  "decision",
  "objection",
  "tech_stack",
  "contact_note",
  "rule",
] as const;
export type AgentMemoryCategory = (typeof AGENT_MEMORY_CATEGORIES)[number];

export interface SaveAgentMemoryFactInput {
  spaceId: string;
  scope: AgentMemoryScope;
  scopeId: string;
  category: AgentMemoryCategory;
  key: string;
  content: string;
  source?: string | null;
  confidence?: number;
  createdByBotId?: string | null;
  createdByUserId?: string | null;
}

export interface SearchAgentMemoryFactsInput {
  spaceId: string;
  scope?: AgentMemoryScope;
  scopeId?: string;
  category?: AgentMemoryCategory;
  query?: string;
  limit?: number;
}

const MAX_KEY_CHARS = 120;
const MAX_CONTENT_CHARS = 1_200;
const MAX_FACTS_PER_SCOPE = 200;
const SNAPSHOT_CHAR_BUDGET = 2_200;

export function normalizeMemoryKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, MAX_KEY_CHARS);
}

/**
 * Upserts a Hermes-style structured long-term memory fact strictly scoped to `spaceId`.
 * Deduplicates by `(spaceId, scope, scopeId, key)` and enforces per-fact and per-scope size limits.
 */
export async function saveAgentMemoryFact(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  input: SaveAgentMemoryFactInput,
) {
  const key = normalizeMemoryKey(input.key);
  const content = input.content.trim().slice(0, MAX_CONTENT_CHARS);
  if (!key) throw new Error("Memory fact key cannot be empty.");
  if (!content) throw new Error("Memory fact content cannot be empty.");

  const scopeId =
    input.scope === "workspace"
      ? input.spaceId
      : input.scopeId.trim().slice(0, 120) || input.spaceId;
  const confidence =
    typeof input.confidence === "number" && Number.isFinite(input.confidence)
      ? Math.max(0, Math.min(1, input.confidence))
      : 1.0;

  const saved = await prisma.agentMemoryFact.upsert({
    where: {
      spaceId_scope_scopeId_key: {
        spaceId: input.spaceId,
        scope: input.scope,
        scopeId,
        key,
      },
    },
    create: {
      spaceId: input.spaceId,
      scope: input.scope,
      scopeId,
      category: input.category,
      key,
      content,
      source: input.source?.trim().slice(0, 200) || null,
      confidence,
      createdByBotId: input.createdByBotId?.trim().slice(0, 80) || null,
      createdByUserId: input.createdByUserId?.trim().slice(0, 80) || null,
      lastUsedAt: new Date(),
    },
    update: {
      category: input.category,
      content,
      source: input.source?.trim().slice(0, 200) || null,
      confidence,
      ...(input.createdByBotId ? { createdByBotId: input.createdByBotId.trim().slice(0, 80) } : {}),
      ...(input.createdByUserId
        ? { createdByUserId: input.createdByUserId.trim().slice(0, 80) }
        : {}),
      lastUsedAt: new Date(),
    },
  });

  // Cap memory growth per scope by pruning oldest low-touch facts beyond MAX_FACTS_PER_SCOPE.
  if (typeof prisma.agentMemoryFact.count === "function") {
    const total = await prisma.agentMemoryFact.count({
      where: { spaceId: input.spaceId, scope: input.scope, scopeId },
    });
    if (total > MAX_FACTS_PER_SCOPE && typeof prisma.agentMemoryFact.deleteMany === "function") {
      const oldest = await prisma.agentMemoryFact.findMany({
        where: { spaceId: input.spaceId, scope: input.scope, scopeId },
        orderBy: [{ updatedAt: "asc" }],
        take: total - MAX_FACTS_PER_SCOPE,
        select: { id: true },
      });
      if (oldest.length > 0) {
        await prisma.agentMemoryFact.deleteMany({
          where: { spaceId: input.spaceId, id: { in: oldest.map((r) => r.id) } },
        });
      }
    }
  }

  return {
    id: saved.id,
    spaceId: saved.spaceId,
    scope: saved.scope as AgentMemoryScope,
    scopeId: saved.scopeId,
    category: saved.category as AgentMemoryCategory,
    key: saved.key,
    content: saved.content,
    source: saved.source,
    confidence: saved.confidence,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

const SEARCH_STOPWORDS = new Set([
  "a",
  "o",
  "as",
  "os",
  "e",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "para",
  "por",
  "com",
  "sem",
  "um",
  "uma",
  "que",
  "the",
  "and",
  "for",
  "of",
  "to",
  "in",
]);

function normalizeSearchText(raw: string): string {
  return raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function tokenizeQuery(raw: string): string[] {
  const tokens = normalizeSearchText(raw)
    .split(/[^a-z0-9._-]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !SEARCH_STOPWORDS.has(token));
  return [...new Set(tokens)];
}

/**
 * Searches structured long-term memory facts strictly inside `spaceId`.
 * Supports multi-word, accent-insensitive queries (e.g. "ICP regiao Sao Paulo Parana")
 * ranked by token overlap so natural follow-up lookups never miss updated facts.
 */
export async function searchAgentMemoryFacts(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  input: SearchAgentMemoryFactsInput,
) {
  const take =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(50, Math.floor(input.limit)))
      : 20;
  const q = input.query?.trim();
  const tokens = q ? tokenizeQuery(q) : [];

  const baseWhere = {
    spaceId: input.spaceId,
    ...(input.scope ? { scope: input.scope } : {}),
    ...(input.scopeId?.trim() ? { scopeId: input.scopeId.trim() } : {}),
    ...(input.category ? { category: input.category } : {}),
  };

  // Pull a bounded pool of recent facts for this workspace/scope when querying so accent differences
  // (e.g. "regiao" vs "região") and multi-word queries rank accurately without missing rows.
  const poolTake = q ? Math.max(take * 5, 100) : take;
  const candidates = await prisma.agentMemoryFact.findMany({
    where: baseWhere,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: poolTake,
  });

  const rows =
    q && tokens.length > 0
      ? candidates
          .map((row) => {
            const haystack = normalizeSearchText(
              `${row.key} ${row.content} ${row.source ?? ""} ${row.category}`,
            );
            const fullPhrase = normalizeSearchText(q);
            let score = haystack.includes(fullPhrase) ? tokens.length + 2 : 0;
            for (const token of tokens) {
              if (haystack.includes(token)) score += 1;
            }
            return { row, score };
          })
          .filter((entry) => entry.score > 0)
          .sort(
            (a, b) => b.score - a.score || b.row.updatedAt.getTime() - a.row.updatedAt.getTime(),
          )
          .slice(0, take)
          .map((entry) => entry.row)
      : candidates.slice(0, take);

  if (rows.length > 0 && typeof prisma.agentMemoryFact.updateMany === "function") {
    void prisma.agentMemoryFact
      .updateMany({
        where: { spaceId: input.spaceId, id: { in: rows.map((r) => r.id) } },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => undefined);
  }

  return rows.map((row) => ({
    id: row.id,
    scope: row.scope as AgentMemoryScope,
    scopeId: row.scopeId,
    category: row.category as AgentMemoryCategory,
    key: row.key,
    content: row.content,
    source: row.source,
    confidence: row.confidence,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/**
 * Deletes a single structured long-term memory fact strictly inside `spaceId`.
 */
export async function deleteAgentMemoryFact(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  input: { spaceId: string; id: string },
): Promise<boolean> {
  const result = await prisma.agentMemoryFact.deleteMany({
    where: { spaceId: input.spaceId, id: input.id },
  });
  return result.count > 0;
}

/**
 * Loads a compact Hermes-style frozen memory snapshot for prompt injection (strictly scoped to `spaceId`),
 * combining workspace rules/preferences + selected account facts (if any) + user preferences,
 * bounded to `SNAPSHOT_CHAR_BUDGET` characters so it preserves prompt-cache efficiency.
 */
export async function loadMemoryContextSnapshot(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  input: {
    spaceId: string;
    userId?: string;
    selectedAccountId?: string;
  },
): Promise<string | undefined> {
  if (typeof prisma.agentMemoryFact?.findMany !== "function") return undefined;
  const scopes: Array<{ scope: string; scopeId: string }> = [
    { scope: "workspace", scopeId: input.spaceId },
  ];
  if (input.selectedAccountId?.trim()) {
    scopes.push({ scope: "account", scopeId: input.selectedAccountId.trim() });
  }
  if (input.userId?.trim()) {
    scopes.push({ scope: "user", scopeId: input.userId.trim() });
  }

  const rows = await prisma.agentMemoryFact.findMany({
    where: {
      spaceId: input.spaceId,
      OR: scopes,
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 25,
  });
  if (rows.length === 0) return undefined;

  const lines: string[] = [];
  let used = 0;
  for (const row of rows) {
    const prefix =
      row.scope === "account"
        ? `[account:${row.scopeId}][${row.category}]`
        : `[${row.scope}][${row.category}]`;
    const line = `- ${prefix} ${row.key}: ${row.content.replace(/\s+/g, " ").trim()}`;
    if (used + line.length + 1 > SNAPSHOT_CHAR_BUDGET) break;
    lines.push(line);
    used += line.length + 1;
  }
  if (lines.length === 0) return undefined;
  return `<workspace_memory_facts>\n${lines.join("\n")}\n</workspace_memory_facts>`;
}
