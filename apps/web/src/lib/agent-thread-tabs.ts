// Copiado do OpenBot: src/renderer/src/features/agent-threads/agent-thread-tabs.ts
// Solid signals -> um store simples com subscribe (useSyncExternalStore). As tarefas do agente
// viram os tópicos do bot (rpc.topics). Painel lateral, exclusão com desfazer e "vistos" não
// foram portados: o Althius só arquiva tópicos.
import { useSyncExternalStore } from "react";
import { DRAFT_THREAD_ID, MAIN_THREAD_ID } from "../components/threads/thread-types";
import {
  type AgentThreadTabs,
  readThreadTabs,
  type ThreadTabsByServer,
  type ThreadTabsStorage,
  writeThreadTabs,
} from "./thread-tabs-storage";

const NO_TABS: AgentThreadTabs = { open: [], active: null, side: [] };

/** What the tabs need to know about a topic: whether it exists and is archived. */
export interface TabTopic {
  id: string;
  closedAt: string | null;
}

export interface AgentThreadTabsOptions {
  serverId: () => string;
  /** The bot's last loaded topics, or undefined while they have never loaded. */
  topics: (agentId: string) => readonly TabTopic[] | undefined;
  storage?: ThreadTabsStorage | null;
}

export function createAgentThreadTabs(options: AgentThreadTabsOptions) {
  const { serverId, topics } = options;
  const storage = options.storage;
  let tabsByServer: ThreadTabsByServer = readThreadTabs(storage);
  let drafts: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => {
    version += 1;
    for (const listener of listeners) listener();
  };

  const storedTabs = (agentId: string): AgentThreadTabs =>
    tabsByServer[serverId()]?.[agentId] ?? NO_TABS;
  const task = (agentId: string, id: string): TabTopic | undefined =>
    topics(agentId)?.find((entry) => entry.id === id);
  const shown = (agentId: string, id: string): boolean => {
    const entry = task(agentId, id);
    return entry !== undefined && entry.closedAt === null;
  };
  const resting = (agentId: string, id: string): boolean => task(agentId, id)?.closedAt != null;
  const openIds = (agentId: string): string[] =>
    storedTabs(agentId).open.filter((id) => shown(agentId, id));
  const kept = (agentId: string, ids: readonly string[]): string[] =>
    ids.filter((id) => !topics(agentId) || task(agentId, id) !== undefined);
  const keptIds = (agentId: string): string[] => kept(agentId, storedTabs(agentId).open);
  const hasDraft = (agentId: string) => drafts.has(agentId);
  const tabOrder = (agentId: string): string[] => [
    MAIN_THREAD_ID,
    ...openIds(agentId),
    ...(hasDraft(agentId) ? [DRAFT_THREAD_ID] : []),
  ];

  function activeId(agentId: string): string {
    const active = storedTabs(agentId).active;
    if (active === DRAFT_THREAD_ID) return hasDraft(agentId) ? DRAFT_THREAD_ID : MAIN_THREAD_ID;
    if (active === null) return MAIN_THREAD_ID;
    // Before the topics load, trust the stored tab so a reload reopens it at once.
    if (!topics(agentId))
      return storedTabs(agentId).open.includes(active) ? active : MAIN_THREAD_ID;
    return shown(agentId, active) && openIds(agentId).includes(active) ? active : MAIN_THREAD_ID;
  }

  function writeTabs(agentId: string, tabs: AgentThreadTabs | null): void {
    const server = serverId();
    const stored = readThreadTabs(storage);
    const agents = { ...stored[server] };
    if (tabs && (tabs.open.length > 0 || tabs.active !== null || tabs.side.length > 0))
      agents[agentId] = { open: tabs.open, active: tabs.active, side: tabs.side };
    else delete agents[agentId];
    const next = { ...stored, [server]: agents };
    if (Object.keys(agents).length === 0) delete next[server];
    tabsByServer = next;
    writeThreadTabs(next, storage);
    emit();
  }

  function setDraft(agentId: string, shownDraft: boolean): void {
    if (drafts.has(agentId) === shownDraft) return;
    const next = new Set(drafts);
    if (shownDraft) next.add(agentId);
    else next.delete(agentId);
    drafts = next;
    emit();
  }

  function withRestingTabs(
    agentId: string,
    open: readonly string[],
    dropped: readonly string[],
  ): string[] {
    const before = keptIds(agentId);
    const result = [...open];
    before.forEach((id, index) => {
      if (!resting(agentId, id) || result.includes(id) || dropped.includes(id)) return;
      const neighbor = before.slice(0, index).findLast((other) => result.includes(other));
      result.splice(neighbor === undefined ? 0 : result.indexOf(neighbor) + 1, 0, id);
    });
    return result;
  }

  function setOrder(
    agentId: string,
    order: readonly string[],
    active: string,
    dropped: readonly string[] = [],
  ): void {
    const open = order.filter((id) => id !== MAIN_THREAD_ID && id !== DRAFT_THREAD_ID);
    setDraft(agentId, order.includes(DRAFT_THREAD_ID));
    writeTabs(agentId, {
      open: withRestingTabs(agentId, open, dropped),
      active: active === MAIN_THREAD_ID ? null : active,
      side: storedTabs(agentId).side,
    });
  }

  function open(agentId: string, id: string): void {
    if (id === MAIN_THREAD_ID || id === DRAFT_THREAD_ID) {
      writeTabs(agentId, {
        open: keptIds(agentId),
        active: id === MAIN_THREAD_ID ? null : id,
        side: storedTabs(agentId).side,
      });
      return;
    }
    const ids = keptIds(agentId);
    writeTabs(agentId, {
      open: ids.includes(id) ? ids : [...ids, id],
      active: id,
      side: storedTabs(agentId).side.filter((sideId) => sideId !== id),
    });
  }

  function startNew(agentId: string): void {
    setDraft(agentId, true);
    writeTabs(agentId, {
      open: keptIds(agentId),
      active: DRAFT_THREAD_ID,
      side: storedTabs(agentId).side,
    });
  }

  function close(agentId: string, id: string): void {
    if (id === MAIN_THREAD_ID) return;
    if (storedTabs(agentId).side.includes(id)) {
      closeSide(agentId, id);
      return;
    }
    const order = tabOrder(agentId);
    const index = order.indexOf(id);
    const next = order.filter((entry) => entry !== id);
    const current = activeId(agentId);
    setOrder(
      agentId,
      next,
      current === id ? (next[Math.max(0, index - 1)] ?? MAIN_THREAD_ID) : current,
      [id],
    );
  }

  function closeOthers(agentId: string, id: string): void {
    setOrder(
      agentId,
      id === MAIN_THREAD_ID ? [MAIN_THREAD_ID] : [MAIN_THREAD_ID, id],
      id,
      keptIds(agentId),
    );
  }

  function closeToTheRight(agentId: string, id: string): void {
    const order = tabOrder(agentId);
    const next = order.slice(0, order.indexOf(id) + 1);
    const current = activeId(agentId);
    const stored = keptIds(agentId);
    setOrder(
      agentId,
      next,
      next.includes(current) ? current : id,
      stored.slice(stored.indexOf(id) + 1),
    );
  }

  function move(agentId: string, id: string, index: number): void {
    const order = tabOrder(agentId).filter((entry) => entry !== id && entry !== MAIN_THREAD_ID);
    order.splice(index, 0, id);
    const sides = order.filter((entry) => entry !== DRAFT_THREAD_ID);
    setOrder(
      agentId,
      [MAIN_THREAD_ID, ...sides, ...(hasDraft(agentId) ? [DRAFT_THREAD_ID] : [])],
      activeId(agentId),
    );
  }

  /** After the server archived the topic (OpenBot: archive after tasks.closeTask). */
  function archived(agentId: string, id: string): void {
    close(agentId, id);
  }

  /** The draft's first message started this topic (OpenBot: sendDraft). */
  function started(agentId: string, id: string): void {
    const stillOpen = activeId(agentId) === DRAFT_THREAD_ID;
    setDraft(agentId, false);
    writeTabs(agentId, {
      open: [...keptIds(agentId).filter((entry) => entry !== id), id],
      active: stillOpen ? id : storedTabs(agentId).active,
      side: storedTabs(agentId).side,
    });
  }

  function sideIds(agentId: string): string[] {
    return kept(agentId, storedTabs(agentId).side).filter((id) => shown(agentId, id));
  }

  function toSide(agentId: string, id: string): void {
    if (id === MAIN_THREAD_ID || id === DRAFT_THREAD_ID) return;
    const stored = storedTabs(agentId);
    const open = keptIds(agentId).filter((openId) => openId !== id);
    const side = [...stored.side.filter((sideId) => sideId !== id), id];
    const active = stored.active === id ? (open.at(-1) ?? null) : stored.active;
    writeTabs(agentId, { open, active, side });
  }

  function toChat(agentId: string, id: string): void {
    const stored = storedTabs(agentId);
    if (!stored.side.includes(id)) return;
    writeTabs(agentId, {
      open: [...keptIds(agentId).filter((openId) => openId !== id), id],
      active: id,
      side: stored.side.filter((sideId) => sideId !== id),
    });
  }

  function closeSide(agentId: string, id: string): void {
    const stored = storedTabs(agentId);
    if (!stored.side.includes(id)) return;
    writeTabs(agentId, {
      open: keptIds(agentId),
      active: stored.active,
      side: stored.side.filter((sideId) => sideId !== id),
    });
  }

  /** A branch opened right after its source tab (OpenBot: branch). */
  function branched(agentId: string, sourceTaskId: string | null, id: string): void {
    const ids = keptIds(agentId).filter((entry) => entry !== id);
    const at = sourceTaskId === null ? -1 : ids.indexOf(sourceTaskId);
    ids.splice(at < 0 ? ids.length : at + 1, 0, id);
    writeTabs(agentId, { open: ids, active: id, side: storedTabs(agentId).side });
  }

  /** The topic the chat shows for this bot, or undefined for its main chat or a draft. */
  function topicId(agentId: string): string | undefined {
    const active = activeId(agentId);
    return active === MAIN_THREAD_ID || active === DRAFT_THREAD_ID ? undefined : active;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    /** Topics changed: tabs that hang on them may now show or drop. */
    refresh: emit,
    activeId,
    tabOrder,
    openIds,
    hasDraft,
    open,
    startNew,
    close,
    closeOthers,
    closeToTheRight,
    move,
    archived,
    started,
    branched,
    topicId,
    sideIds,
    toSide,
    toChat,
    closeSide,
  };
}

export type AgentThreadTabsStore = ReturnType<typeof createAgentThreadTabs>;

/** Re-renders when the tabs change; read the store's methods during render. */
export function useAgentThreadTabsVersion(store: AgentThreadTabsStore): number {
  return useSyncExternalStore(store.subscribe, store.version, store.version);
}
