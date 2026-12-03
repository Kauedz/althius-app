// Copiado do OpenBot: packages/ui/src/features/conversation/threads/thread-items.ts (sideThreadItem)
// AgentTask -> Topic do Althius: um tópico rodando é "working"; não lido conta como 1.
import type { Topic } from "@althius/contracts";
import type { ThreadItem, ThreadStatus } from "./thread-types";

export function topicThreadStatus(topic: Pick<Topic, "running">): ThreadStatus {
  return topic.running ? { kind: "working" } : { kind: "idle" };
}

export function topicThreadItem(
  topic: Pick<Topic, "id" | "title" | "updatedAt" | "running" | "unread">,
): ThreadItem {
  const item: ThreadItem = {
    id: topic.id,
    kind: "side",
    title: topic.title,
    updatedAt: topic.updatedAt,
    status: topicThreadStatus(topic),
  };
  if (topic.unread) item.unread = 1;
  return item;
}

/** Open topics, newest first, as the sidebar lists them. */
export function openTopicItems(topics: readonly Topic[]): ThreadItem[] {
  return topics
    .filter((topic) => topic.closedAt === null)
    .map(topicThreadItem)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}
