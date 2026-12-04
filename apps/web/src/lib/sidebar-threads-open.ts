// OpenBot: packages/ui/src/features/sidebar/sidebar-scope (agentThreadsOpen / toggleAgentThreads).
// Which bots show their topics under them in the sidebar, kept across reloads.
import { useSyncExternalStore } from "react";

const KEY = "althius:sidebar-agent-threads:v1";
const MAX = 200;
const listeners = new Set<() => void>();

function read(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

let open: readonly string[] = typeof window === "undefined" ? [] : read();

export function agentThreadsOpen(agentId: string): boolean {
  return open.includes(agentId);
}

export function toggleAgentThreads(agentId: string): void {
  open = agentThreadsOpen(agentId)
    ? open.filter((id) => id !== agentId)
    : [...open, agentId].slice(-MAX);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(open));
  } catch {}
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAgentThreadsOpen(agentId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => agentThreadsOpen(agentId),
    () => false,
  );
}

let openVersion = 0;
listeners.add(() => {
  openVersion += 1;
});

/** Re-renders when any bot's topics are shown or hidden. */
export function useAgentThreadsOpenVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => openVersion,
    () => 0,
  );
}
