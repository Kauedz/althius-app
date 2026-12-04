// Copiado do OpenBot: src/renderer/src/features/agent-threads/thread-tabs-storage.ts
// (parte das abas; "server" vira o espaço do Althius e a chave muda de prefixo).
import { z } from "zod";

export interface AgentThreadTabs {
  open: string[];
  active: string | null;
  side: string[];
}

export type ThreadTabsByServer = Record<string, Record<string, AgentThreadTabs>>;

const THREAD_TABS_STORAGE_KEY = "althius:thread-tabs:v1";
const MAX_STORED_TABS = 50;

export type ThreadTabsStorage = Pick<Storage, "getItem" | "setItem">;

const id = z.string().trim().min(1).max(200);
const idList = z.array(id.nullable().catch(null)).catch([]);
const agentTabsSchema = z.object({
  open: idList,
  active: id.nullable().catch(null),
  side: idList,
});
const threadTabsSchema = z.record(
  id,
  z.record(id, agentTabsSchema.nullable().catch(null)).catch({}),
);

function defaultStorage(): ThreadTabsStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readThreadTabs(
  storage: ThreadTabsStorage | null = defaultStorage(),
): ThreadTabsByServer {
  try {
    const parsed = threadTabsSchema.safeParse(
      JSON.parse(storage?.getItem(THREAD_TABS_STORAGE_KEY) ?? "{}"),
    );
    if (!parsed.success) return {};
    const result: ThreadTabsByServer = {};
    for (const [serverId, agents] of Object.entries(parsed.data)) {
      const byAgent: Record<string, AgentThreadTabs> = {};
      for (const [agentId, tabs] of Object.entries(agents)) {
        if (!tabs) continue;
        const side = uniqueIds(tabs.side);
        const open = uniqueIds(tabs.open).filter((tab) => !side.includes(tab));
        if (open.length > 0 || side.length > 0 || tabs.active)
          byAgent[agentId] = { open, active: tabs.active, side };
      }
      if (Object.keys(byAgent).length > 0) result[serverId] = byAgent;
    }
    return result;
  } catch {
    return {};
  }
}

function uniqueIds(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.flatMap((tab) => (tab ? [tab] : [])))].slice(0, MAX_STORED_TABS);
}

export function writeThreadTabs(
  tabs: ThreadTabsByServer,
  storage: ThreadTabsStorage | null = defaultStorage(),
): void {
  const stored = Object.fromEntries(
    Object.entries(tabs).map(([serverId, agents]) => [
      serverId,
      Object.fromEntries(
        Object.entries(agents).map(([agentId, agent]) => [
          agentId,
          { open: [...agent.open, ...agent.side], active: agent.active, side: agent.side },
        ]),
      ),
    ]),
  );
  try {
    storage?.setItem(THREAD_TABS_STORAGE_KEY, JSON.stringify(stored));
  } catch {}
}
