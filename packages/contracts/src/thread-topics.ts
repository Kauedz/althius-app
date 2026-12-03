import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

// Copiado do OpenBot: packages/contracts/src/input-limits.ts (agentTasks, agentTaskTitle)
export const TOPIC_LIMITS = {
  /** Open topics per bot (OpenBot INPUT_LIMITS.agentTasks). */
  topics: 50,
  /** Characters in a topic title (OpenBot INPUT_LIMITS.agentTaskTitle). */
  title: 120,
} as const;

// Copiado do OpenBot: src/backend/agent-threads/agent-thread-store.ts (AGENT_THREAD_TITLE_SOURCES, sem "agent")
export const TOPIC_TITLE_SOURCES = ["auto", "user"] as const;
export type TopicTitleSource = (typeof TOPIC_TITLE_SOURCES)[number];

// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (agentThreadTitle)
export function topicTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim();
  return title && title.length <= TOPIC_LIMITS.title && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)
    ? title
    : null;
}

// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (fitAgentTaskTitle)
export function fitTopicTitle(title: string): string {
  const limit = TOPIC_LIMITS.title;
  return title.length > limit ? `${title.slice(0, limit - 1)}…` : title;
}

// Copiado do OpenBot: src/backend/agent-tasks/agent-tasks.ts (taskTitle). O Althius não tem
// referências de anexo no texto, então expandAttachmentReferences não se aplica.
export function topicTitleFromText(text: string): string {
  const line =
    text
      .split("\n")
      .map((part) => part.trim())
      .find((part) => part.length > 0) ?? "";
  return fitTopicTitle(line);
}

// Copiado do OpenBot: src/backend/agent-tasks/agent-tasks.ts (BRANCH_NUMBER_ROOM, branchTitle)
export const BRANCH_NUMBER_ROOM = 6;

export function branchTopicTitle(sourceTitle: string, titles: readonly string[]): string {
  const room = TOPIC_LIMITS.title - BRANCH_NUMBER_ROOM;
  const root = sourceTitle.length > room ? `${sourceTitle.slice(0, room - 1)}…` : sourceTitle;
  const prefix = `${root} #`;
  let last = 1;
  for (const title of titles) {
    const number = title.startsWith(prefix) ? title.slice(prefix.length) : "";
    if (/^\d{1,4}$/.test(number)) last = Math.max(last, Number(number));
  }
  return `${prefix}${last + 1}`;
}

// Copiado do OpenBot: src/backend/agent-tasks/agent-tasks.ts (#branchSource: título-base de um ramo)
export function branchSourceTitle(topic: {
  title: string;
  titleSource: TopicTitleSource;
  branched: boolean;
}): string {
  return topic.branched && topic.titleSource === "auto"
    ? topic.title.replace(/ #\d+$/, "")
    : topic.title;
}

/**
 * Why a topic request was refused. The messages are OpenBot's English catalog
 * (packages/i18n/src/messages/en/error/backend.ts); the web shows the pt-BR text by reason.
 */
export const TOPIC_ERROR_MESSAGES = {
  "not-found": "This thread is not available.",
  archived: "This thread is archived. Restore it to send a message.",
  "title-required": "Give the thread a short title.",
  "open-limit": `This agent has ${TOPIC_LIMITS.topics} open threads. Archive a thread, then start or restore another one.`,
  "source-busy": "Stop the current turn before you branch this chat.",
  "message-not-found": "You can branch only from a finished answer of the agent.",
} as const;
export type TopicErrorReason = keyof typeof TOPIC_ERROR_MESSAGES;

export const TopicTitleInput = z
  .string()
  .trim()
  .min(1)
  .max(TOPIC_LIMITS.title)
  .refine((value) => topicTitle(value) !== null, {
    message: TOPIC_ERROR_MESSAGES["title-required"],
  });

// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (AgentTaskBranch)
export const TopicBranchSchema = z.object({
  /** null when the branch came from the bot's main chat. */
  sourceTopicId: Id.nullable(),
  sourceTitle: z.string().max(TOPIC_LIMITS.title).nullable(),
  sourceMessageId: Id,
  throughMessageId: Id,
});
export type TopicBranch = z.infer<typeof TopicBranchSchema>;

// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (AgentTask, campos que o Althius tem)
export const TopicSchema = z.object({
  id: Id,
  botId: Id,
  title: z.string().max(TOPIC_LIMITS.title),
  titleSource: z.enum(TOPIC_TITLE_SOURCES),
  /** A run of the bot is active in this topic. */
  running: z.boolean(),
  unread: z.boolean(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  closedAt: IsoDate.nullable(),
  branch: TopicBranchSchema.nullable(),
});
export type Topic = z.infer<typeof TopicSchema>;

export const TopicListSchema = z.object({
  topics: z.array(TopicSchema).max(TOPIC_LIMITS.topics),
  limit: z.number().int().positive(),
});

export const TopicListInput = z.object({ botId: Id, archived: z.boolean().optional() });
export const TopicInput = z.object({ botId: Id, topicId: Id });
export const RenameTopicInput = TopicInput.extend({ title: TopicTitleInput });
// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (StartAgentTaskInput)
export const StartTopicInput = z.object({
  botId: Id,
  text: z.string().trim().min(1).max(20_000),
  artifactIds: z.array(Id).max(20).optional(),
  /** Repeating a start with the same nonce returns the same topic. */
  clientNonce: z.string().min(1).max(200).optional(),
});
// Copiado do OpenBot: packages/contracts/src/ipc-agent-tasks.ts (BranchAgentTaskInput)
export const BranchTopicInput = z.object({
  botId: Id,
  /** null branches the bot's main chat. */
  topicId: Id.nullable(),
  messageId: Id,
  requestId: z.string().min(1).max(200),
  /** Language of the fallback title ("Chat ramificado"). */
  locale: z.enum(["pt-BR", "en"]).optional(),
});
