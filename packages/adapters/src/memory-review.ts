// Background memory review, ported from OpenBot src/backend/agent/memory-review.ts
// (Effect fibers → a keyed background job) and adapted to Althius: the review reads a
// thread from its cursor, writes agent_memory_facts, and leaves at most one skill
// suggestion for the bot to ask about in its next answer.
import type { AgentRunRequest, AgentRuntime, JobPublisher } from "@althius/adapter-kit";
import { memoryReviewJob } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { blocksToAgentHistoryText } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import {
  advanceMemoryReview,
  deleteAgentMemoryFact,
  loadMemoryReview,
  normalizeMemoryKey,
  recordMemoryReviewTurn,
  recordUsage,
  saveAgentMemoryFact,
  takePendingSkillSuggestion,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { resolveDeploymentModel } from "./deployment-model.js";
import {
  acceptedSuggestion,
  MEMORY_REVIEW_INSTRUCTIONS,
  type MemoryReviewOperation,
  memoryReviewPrompt,
  parseMemoryReviewAnswer,
  type ReviewFact,
  type ReviewSkill,
  type SkillSuggestion,
} from "./memory-review-prompt.js";

/** A review after this many counted turns, at once. */
export const MEMORY_REVIEW_INTERVAL = 20;
/** Or after a quiet spell, once the chat has this many new turns. */
export const MEMORY_REVIEW_IDLE_TURNS = 3;
export const MEMORY_REVIEW_IDLE_MS = 15 * 60_000;
export const MEMORY_REVIEW_MESSAGES = 200;
export const MEMORY_REVIEW_TRANSCRIPT_CHARS = 40_000;
const MEMORY_REVIEW_FACTS = 80;
const MEMORY_REVIEW_SKILLS = 50;
const MEMORY_REVIEW_TIMEOUT_MS = 3 * 60_000;
export const MEMORY_REVIEW_SOURCE = "memory_review";

/** Off only when the deployment says so. */
export function memoryReviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ALTHIUS_MEMORY_REVIEW !== "off";
}

/** Turns a person had with the bot. Routines, webhooks and external chats do not count. */
const COUNTED_TRIGGERS = new Set(["user", "follow_up", "call_end"]);
export function memoryReviewCountsTrigger(trigger: string): boolean {
  return COUNTED_TRIGGERS.has(trigger);
}

/** How long to wait before the review; null when it is not due yet. */
export function memoryReviewDelay(pendingTurns: number): number | null {
  if (pendingTurns >= MEMORY_REVIEW_INTERVAL) return 0;
  if (pendingTurns >= MEMORY_REVIEW_IDLE_TURNS) return MEMORY_REVIEW_IDLE_MS;
  return null;
}

/**
 * Counts a finished turn and schedules the review. The job is keyed to the thread, so each
 * new turn moves a waiting review later: it runs once the chat goes quiet.
 */
export async function scheduleMemoryReview(
  deps: { prisma: Pick<PrismaClient, "agentMemoryReview">; jobs: JobPublisher },
  run: { spaceId: string; userId: string; botId: string; trigger: string },
  threadId: string,
  now = Date.now(),
): Promise<void> {
  if (!memoryReviewEnabled() || !memoryReviewCountsTrigger(run.trigger)) return;
  // Test doubles and older clients without the table skip the review.
  if (typeof deps.prisma.agentMemoryReview?.upsert !== "function") return;
  const state = await recordMemoryReviewTurn(deps.prisma, {
    spaceId: run.spaceId,
    botId: run.botId,
    userId: run.userId,
    threadId,
  });
  const delay = memoryReviewDelay(state.pendingTurns);
  if (delay === null) return;
  await deps.jobs.enqueue(memoryReviewJob(threadId, delay > 0 ? new Date(now + delay) : undefined));
}

/** Facts the person wrote or chose, and lasting rules, stay as they are. */
export function userControlledFact(fact: { source: string | null; category: string }): boolean {
  return fact.source === "manual" || fact.source === "user" || fact.category === "rule";
}

export interface MemoryChange {
  type: "add" | "update" | "forget";
  key: string;
  text?: string;
}

/** Applies the review's operations; skips anything that would touch a user-controlled fact. */
export async function applyMemoryReviewOperations(
  prisma: Pick<PrismaClient, "agentMemoryFact">,
  scope: { spaceId: string; userId: string; botId: string },
  facts: readonly ReviewFact[],
  operations: readonly MemoryReviewOperation[],
): Promise<MemoryChange[]> {
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const changes: MemoryChange[] = [];
  for (const operation of operations) {
    if (operation.type === "add") {
      const key = normalizeMemoryKey(operation.key);
      const scopeId =
        operation.scope === "user"
          ? scope.userId
          : operation.scope === "bot"
            ? scope.botId
            : scope.spaceId;
      const clash = facts.find(
        (fact) => fact.scope === operation.scope && fact.key === key && fact.userControlled,
      );
      if (!key || clash) continue;
      await saveAgentMemoryFact(prisma, {
        spaceId: scope.spaceId,
        scope: operation.scope,
        scopeId,
        category: operation.category,
        key,
        content: operation.text,
        source: MEMORY_REVIEW_SOURCE,
        createdByBotId: scope.botId,
      });
      changes.push({ type: "add", key, text: operation.text });
      continue;
    }
    const fact = byId.get(operation.memoryId);
    if (!fact || fact.userControlled) continue;
    if (operation.type === "update") {
      await prisma.agentMemoryFact.updateMany({
        where: { id: fact.id, spaceId: scope.spaceId },
        data: { content: operation.text, source: MEMORY_REVIEW_SOURCE },
      });
      changes.push({ type: "update", key: fact.key, text: operation.text });
    } else {
      await deleteAgentMemoryFact(prisma, { spaceId: scope.spaceId, id: fact.id });
      changes.push({ type: "forget", key: fact.key });
    }
  }
  return changes;
}

/** The newest messages that fit the budget, oldest first. */
export function reviewTranscript(
  messages: ReadonlyArray<{ role: string; blocks: unknown }>,
  budget = MEMORY_REVIEW_TRANSCRIPT_CHARS,
): string {
  const parts: string[] = [];
  let used = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    const text = blocksToAgentHistoryText(message.blocks as MessageBlock[]).trim();
    if (!text) continue;
    const line = `${message.role === "user" ? "person" : message.role}: ${text}`;
    if (used + line.length + 2 > budget) break;
    parts.push(line);
    used += line.length + 2;
  }
  return parts.reverse().join("\n\n");
}

/** What the next answer is told, once, when the review found a lesson worth a skill. */
export function skillSuggestionContext(suggestion: SkillSuggestion): string {
  const tool = suggestion.action === "update" ? "skill_update" : "skill_create";
  return [
    "<memory_review_skill_suggestion>",
    `A review of your earlier chats found a lesson for the skill "${suggestion.name}": ${suggestion.message}`,
    `At the end of your next answer, ask the person in one short sentence whether to save it (${suggestion.action === "update" ? "add it to that skill" : "as a new skill"}). Only when they say yes, call ${tool}. Ask only once; if they decline, drop it.`,
    "</memory_review_skill_suggestion>",
  ].join("\n");
}

export interface MemoryReviewDeps {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  deploymentModelKey?: string;
  deploymentModelConfigured?: boolean;
  resolveModel?: (scope: {
    userId: string;
    spaceId: string;
    botId?: string;
  }) => Promise<AgentRunRequest["model"]>;
}

async function reviewModel(
  deps: MemoryReviewDeps,
  scope: { userId: string; spaceId: string; botId: string },
): Promise<AgentRunRequest["model"]> {
  if (deps.resolveModel) return deps.resolveModel(scope);
  const fallback = resolveDeploymentModel();
  if (deps.deploymentModelConfigured) {
    return { provider: fallback.provider, id: fallback.model, apiKey: deps.deploymentModelKey };
  }
  const settings = await deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } });
  return {
    provider: settings?.defaultModelProvider ?? "scripted",
    id: settings?.defaultModelId ?? "scripted",
    apiKey: undefined,
  };
}

/** The background job: review the thread since its cursor and move the cursor on. */
export async function reviewThreadMemory(deps: MemoryReviewDeps, threadId: string): Promise<void> {
  if (!memoryReviewEnabled()) return;
  const thread = await deps.prisma.thread.findUnique({
    where: { id: threadId },
    select: { id: true, botId: true, spaceId: true, userId: true },
  });
  if (!thread?.botId) return;
  const botId = thread.botId;
  const review = await loadMemoryReview(deps.prisma, threadId);
  const fromSeq = review?.reviewedUpToSeq ?? -1;
  const messages = await deps.prisma.message.findMany({
    where: { threadId, seq: { gt: fromSeq } },
    orderBy: { seq: "asc" },
    take: MEMORY_REVIEW_MESSAGES,
    select: { seq: true, role: true, blocks: true },
  });
  if (messages.length === 0) return;
  const toSeq = messages[messages.length - 1]!.seq;
  const transcript = reviewTranscript(messages);
  if (!messages.some((message) => message.role === "user") || !transcript) {
    await advanceMemoryReview(deps.prisma, { threadId, fromSeq, toSeq, changes: [] });
    return;
  }

  const scope = { spaceId: thread.spaceId, userId: thread.userId, botId };
  const model = await reviewModel(deps, scope);
  if (!deps.runtime.describe().capabilities.compaction || model.provider === "scripted") {
    getLogger().info(`memory.review skipped for thread ${threadId}: no usable model`);
    return;
  }
  const [bot, factRows, skillRows] = await Promise.all([
    deps.prisma.bot.findUnique({ where: { id: botId }, select: { name: true, description: true } }),
    deps.prisma.agentMemoryFact.findMany({
      where: {
        spaceId: thread.spaceId,
        OR: [
          { scope: "workspace", scopeId: thread.spaceId },
          { scope: "user", scopeId: thread.userId },
          { scope: "bot", scopeId: botId },
        ],
      },
      orderBy: [{ updatedAt: "desc" }],
      take: MEMORY_REVIEW_FACTS,
    }),
    deps.prisma.agentSkill.findMany({
      where: { spaceId: thread.spaceId, source: "user" },
      orderBy: [{ updatedAt: "desc" }],
      take: MEMORY_REVIEW_SKILLS,
      select: { id: true, name: true, description: true },
    }),
  ]);
  const facts: ReviewFact[] = factRows.map((row) => ({
    id: row.id,
    scope: row.scope,
    category: row.category,
    key: row.key,
    content: row.content,
    userControlled: userControlledFact(row),
  }));
  const skills: ReviewSkill[] = skillRows;
  const prompt = memoryReviewPrompt({
    bot: { name: bot?.name ?? "Bot", description: bot?.description ?? "" },
    facts,
    skills,
    transcript,
  });

  const operationId = `memory-review:${threadId}:${toSeq}`;
  const usageScope = { ...scope, operationId, operationKind: "memory_review" as const };
  let answer = "";
  let failed = false;
  for await (const event of deps.runtime.run(
    {
      botId,
      threadId,
      runId: operationId,
      usageOperationKind: "memory_review",
      onUsage: async (event) => {
        await recordUsage(deps.prisma, event, usageScope);
      },
      prompt,
      instructions: MEMORY_REVIEW_INSTRUCTIONS,
      history: [],
      tools: [],
      model,
      allowSilentEmpty: true,
    },
    {
      operationId: `memory-review:${threadId}`,
      traceId: `memory-review:${threadId}`,
      spaceId: thread.spaceId,
      userId: thread.userId,
      signal: AbortSignal.timeout(MEMORY_REVIEW_TIMEOUT_MS),
    },
  )) {
    if (event.type === "usage" && !event.accounted) {
      await recordUsage(deps.prisma, event, usageScope);
    }
    if (event.type === "done" && event.text) {
      const text = event.text.trim();
      if (/^(?:I hit a problem:|Unknown model )/i.test(text)) failed = true;
      else answer = text;
    }
  }
  if (failed) throw new Error(`memory.review model failed for thread ${threadId}`);
  const parsed = parseMemoryReviewAnswer(answer);
  if (!parsed) {
    // A malformed answer is not retried: another paid attempt reads the same chat.
    getLogger().warn("memory.review answer unusable", { "thread.id": threadId });
    await advanceMemoryReview(deps.prisma, { threadId, fromSeq, toSeq, changes: [] });
    return;
  }
  const changes = await applyMemoryReviewOperations(deps.prisma, scope, facts, parsed.operations);
  const suggestion = acceptedSuggestion(parsed.skill, skills);
  await advanceMemoryReview(deps.prisma, {
    threadId,
    fromSeq,
    toSeq,
    changes,
    ...(suggestion ? { skillSuggestion: JSON.stringify(suggestion) } : {}),
  });
  getLogger().info("memory.review done", {
    "thread.id": threadId,
    "memory.changes": changes.length,
    "memory.skill_suggestion": Boolean(suggestion),
  });
}

/** Reads and clears the skill suggestion a review left for this thread. */
export async function pendingSkillSuggestionContext(
  prisma: Pick<PrismaClient, "agentMemoryReview">,
  threadId: string,
): Promise<string | undefined> {
  if (typeof prisma.agentMemoryReview?.findUnique !== "function") return undefined;
  const raw = await takePendingSkillSuggestion(prisma, threadId);
  if (!raw) return undefined;
  try {
    return skillSuggestionContext(JSON.parse(raw) as SkillSuggestion);
  } catch {
    return undefined;
  }
}
