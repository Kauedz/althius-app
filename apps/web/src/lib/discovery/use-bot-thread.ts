import type { ThreadSnapshot } from "@althius/contracts";
import { runThreadSubscription } from "@althius/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { rpc } from "../rpc";
import { isThreadSnapshotEvent, reduceThreadSnapshot } from "../thread-events";

/**
 * A bot's chat, read and kept live from outside the chat screen, the way a call keeps its own feed. `null` reads
 * nothing.
 */
export function useBotThread(botId: string | null): {
  snapshot: ThreadSnapshot | null;
  reload(): Promise<void>;
} {
  const [snapshot, setSnapshot] = useState<ThreadSnapshot | null>(null);
  const current = useRef<ThreadSnapshot | null>(null);
  const loadRef = useRef<() => Promise<unknown>>(async () => null);

  useEffect(() => {
    current.current = null;
    setSnapshot(null);
    if (!botId) return;
    const controller = new AbortController();
    const commit = (next: ThreadSnapshot | null) => {
      if (!next || controller.signal.aborted) return current.current;
      current.current = next;
      setSnapshot(next);
      return next;
    };
    const load = async () => {
      const next = await rpc.threads.get({ botId }, { signal: controller.signal });
      const known = current.current;
      // A read that answers after a newer event would take the chat back.
      if (known?.threadId === next.threadId && known.cursor > next.cursor) return known;
      return commit(next);
    };
    loadRef.current = load;
    void runThreadSubscription({
      signal: controller.signal,
      loadInitial: load,
      loadHead: () => rpc.threads.head({ botId }, { signal: controller.signal }),
      refresh: load,
      currentSnapshot: () => current.current,
      subscribe: (cursor, signal) => rpc.threads.subscribe({ botId, cursor }, { signal }),
      applyEvent: (event) => {
        if (isThreadSnapshotEvent(event)) commit(reduceThreadSnapshot(current.current, event));
      },
      onEvent: () => undefined,
    });
    return () => controller.abort();
  }, [botId]);

  const reload = useCallback(async () => {
    await loadRef.current().catch(() => undefined);
  }, []);
  return { snapshot, reload };
}
