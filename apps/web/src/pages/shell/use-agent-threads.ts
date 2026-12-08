// Copiado do OpenBot: src/renderer/src/features/agent-threads/sidebar-agent-threads.ts -> apps/web/src/pages/shell/use-agent-threads.ts; e o uso de
// createAgentThreadTabs em WorkspaceConversation (abas do cabeçalho, ramificar, novo tópico).
// Aqui o modelo do Shell: liga a barra lateral e as abas do chat aos tópicos do bot.
import type { Bot, ThreadMessage } from "@althius/contracts";
import { toast } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useMemo } from "react";
import type { SidebarAgentThreadsModel } from "../../components/threads/SidebarAgentThreads";
import { topicThreadItem } from "../../components/threads/thread-items";
import {
  DRAFT_THREAD_ID,
  MAIN_THREAD_ID,
  type ThreadHeaderProps,
  type ThreadItem,
} from "../../components/threads/thread-types";
import { useAgentThreadTabsVersion } from "../../lib/agent-thread-tabs";
import { agentThreadTabs, refreshBotTopics, useBotTopics } from "../../lib/bot-topics";
import type { createSpaceRpc } from "../../lib/rpc";
import {
  agentThreadsOpen,
  toggleAgentThreads,
  useAgentThreadsOpenVersion,
} from "../../lib/sidebar-threads-open";

function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function useAgentThreads({
  rpc,
  active,
  inGroup,
  openBotChat,
  formatTime,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  active: Bot | undefined;
  inGroup: boolean;
  /** Opens the bot's chat (route), before a topic tab is chosen. */
  openBotChat: (botId: string) => void;
  formatTime: (iso: string) => string;
}) {
  const { t } = useLingui();
  const version = useAgentThreadTabsVersion(agentThreadTabs);
  const openVersion = useAgentThreadsOpenVersion();
  const botId = inGroup ? undefined : active?.id;
  const topics = useBotTopics(botId, true);
  const activeThreadId = botId ? agentThreadTabs.activeId(botId) : MAIN_THREAD_ID;

  const archive = useCallback(
    async (agentId: string, threadId: string) => {
      try {
        await rpc.topics.archive({ botId: agentId, topicId: threadId });
        agentThreadTabs.archived(agentId, threadId);
      } catch {
        toast.error(t`Could not archive the topic.`);
      } finally {
        await refreshBotTopics(agentId).catch(() => undefined);
      }
    },
    [rpc, t],
  );

  const rename = useCallback(
    async (agentId: string, threadId: string, title: string) => {
      try {
        await rpc.topics.rename({ botId: agentId, topicId: threadId, title });
      } catch {
        toast.error(t`Could not rename the topic.`);
      } finally {
        await refreshBotTopics(agentId).catch(() => undefined);
      }
    },
    [rpc, t],
  );

  const branch = useCallback(
    async (message: ThreadMessage) => {
      if (!botId) return;
      const source = agentThreadTabs.topicId(botId) ?? null;
      try {
        const topic = await rpc.topics.branch({
          botId,
          topicId: source,
          messageId: message.id,
          requestId: newRequestId(),
        });
        await refreshBotTopics(botId).catch(() => undefined);
        agentThreadTabs.branched(botId, source, topic.id);
      } catch {
        toast.error(t`Could not branch the chat.`);
      }
    },
    [botId, rpc, t],
  );

  const sidebar = useMemo<SidebarAgentThreadsModel>(
    () => ({
      useTopics: useBotTopics,
      openId: (agentId) => agentThreadTabs.topicId(agentId),
      expanded: agentThreadsOpen,
      toggle: toggleAgentThreads,
      onOpen: (agentId, threadId) => {
        openBotChat(agentId);
        agentThreadTabs.open(agentId, threadId);
      },
      onNew: (agentId) => {
        openBotChat(agentId);
        agentThreadTabs.startNew(agentId);
      },
      onArchive: (agentId, threadId) => void archive(agentId, threadId),
      onToSide: (agentId, threadId) => agentThreadTabs.toSide(agentId, threadId),
      formatTime,
    }),
    [archive, formatTime, openBotChat, version, openVersion],
  );

  const header = useMemo<(ThreadHeaderProps & { mainTitle: string }) | null>(() => {
    if (!botId) return null;
    const byId = new Map((topics ?? []).map((topic) => [topic.id, topic]));
    const tabs: ThreadItem[] = agentThreadTabs.openIds(botId).flatMap((id) => {
      const topic = byId.get(id);
      return topic ? [topicThreadItem(topic)] : [];
    });
    if (agentThreadTabs.hasDraft(botId)) {
      tabs.push({
        id: DRAFT_THREAD_ID,
        kind: "draft",
        title: t`New topic`,
        updatedAt: new Date(0).toISOString(),
        status: { kind: "idle" },
      });
    }
    return {
      tabs,
      activeId: agentThreadTabs.activeId(botId),
      canStartNew: true,
      mainTitle: t`Main chat`,
      onOpen: (id) => agentThreadTabs.open(botId, id),
      onNew: () => agentThreadTabs.startNew(botId),
      onClose: (id) => agentThreadTabs.close(botId, id),
      onCloseOthers: (id) => agentThreadTabs.closeOthers(botId, id),
      onCloseToTheRight: (id) => agentThreadTabs.closeToTheRight(botId, id),
      onMove: (id, index) => agentThreadTabs.move(botId, id, index),
      onArchive: (id) => void archive(botId, id),
      onRename: (id, title) => void rename(botId, id, title),
      onToSide: (id) => agentThreadTabs.toSide(botId, id),
    };
  }, [archive, botId, rename, t, topics, version]);

  return {
    sidebar,
    header,
    /** The topic the chat shows, undefined for the main chat or a new-topic draft. */
    topicId:
      activeThreadId === MAIN_THREAD_ID || activeThreadId === DRAFT_THREAD_ID
        ? undefined
        : activeThreadId,
    draft: activeThreadId === DRAFT_THREAD_ID,
    side: botId
      ? agentThreadTabs.sideIds(botId).flatMap((id) => {
          const topic = topics?.find((item) => item.id === id);
          return topic ? [topicThreadItem(topic)] : [];
        })
      : [],
    onToChat: (id: string) => {
      if (botId) agentThreadTabs.toChat(botId, id);
    },
    onCloseSide: (id: string) => {
      if (botId) agentThreadTabs.closeSide(botId, id);
    },
    branch,
  };
}
