// Liga o store de abas (agent-thread-tabs, portado do OpenBot) aos tópicos do servidor.
// OpenBot: tasks.snapshot(agentId) / tasks.loadTasks -> aqui rpc.topics.list via react-query.
import type { Topic } from "@althius/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { createAgentThreadTabs } from "./agent-thread-tabs";
import { queryClient } from "./query";
import { rpc, selectedSpaceId } from "./rpc";

const topicSnapshots = new Map<string, readonly Topic[]>();

export const agentThreadTabs = createAgentThreadTabs({
  serverId: () => selectedSpaceId() ?? "default",
  topics: (botId) => topicSnapshots.get(botId),
});

const RUNNING_POLL_MS = 3_000;
const IDLE_POLL_MS = 30_000;

export function botTopicsKey(botId: string) {
  return ["althius", "bot-topics", selectedSpaceId(), botId] as const;
}

export function setTopicSnapshot(botId: string, topics: readonly Topic[]): void {
  topicSnapshots.set(botId, topics);
  agentThreadTabs.refresh();
}

/** The bot's open topics; loads only while enabled (OpenBot loads on hover or expand). */
export function useBotTopics(
  botId: string | undefined,
  enabled: boolean,
): readonly Topic[] | undefined {
  const query = useQuery({
    queryKey: botTopicsKey(botId ?? ""),
    queryFn: ({ signal }) => rpc.topics.list({ botId: botId ?? "" }, { signal }),
    enabled: Boolean(botId) && enabled,
    staleTime: 2_000,
    refetchInterval: (current) =>
      current.state.data?.topics.some((topic) => topic.running) ? RUNNING_POLL_MS : IDLE_POLL_MS,
  });
  const topics = query.data?.topics;
  useEffect(() => {
    if (botId && topics) setTopicSnapshot(botId, topics);
  }, [botId, topics]);
  return topics;
}

export function refreshBotTopics(botId: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: botTopicsKey(botId) });
}

/** The rpc target for the bot's open tab: its main chat, or the topic shown. */
export function botThreadTarget(botId: string): { botId: string; topicId?: string } {
  const topicId = agentThreadTabs.topicId(botId);
  return topicId ? { botId, topicId } : { botId };
}
