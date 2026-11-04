import type { RealtimeFanout } from "@althius/adapter-kit";
import type { AccountEvent } from "@althius/contracts";

/** A transient "this workspace's accounts changed" signal. Clients refetch the list on any frame. */
export interface AccountEvents {
  notify(spaceId: string): Promise<void>;
  follow(spaceId: string, signal?: AbortSignal): AsyncGenerator<AccountEvent>;
}

export function accountEventTopic(spaceId: string): string {
  return `accounts:${spaceId}`;
}

/** Without a realtime fanout the notifier does nothing and the stream stays open and empty. */
export function createAccountEvents(realtime?: RealtimeFanout): AccountEvents {
  return {
    async notify(spaceId) {
      const payload: AccountEvent = { spaceId, createdAt: new Date().toISOString() };
      await realtime?.publish(accountEventTopic(spaceId), JSON.stringify(payload)).catch(() => {});
    },
    async *follow(spaceId, signal) {
      const queue: AccountEvent[] = [];
      const waiters = new Set<() => void>();
      const unsubscribe = realtime
        ? await realtime
            .subscribe(accountEventTopic(spaceId), () => {
              queue.push({ spaceId, createdAt: new Date().toISOString() });
              for (const wake of [...waiters]) wake();
            })
            .catch(() => async () => {})
        : async () => {};
      try {
        while (!signal?.aborted) {
          const next = queue.shift();
          if (next) {
            yield next;
            continue;
          }
          await new Promise<void>((resolve) => {
            const wake = () => {
              waiters.delete(wake);
              signal?.removeEventListener("abort", wake);
              resolve();
            };
            waiters.add(wake);
            signal?.addEventListener("abort", wake, { once: true });
            if (signal?.aborted) wake();
          });
        }
      } finally {
        waiters.clear();
        await unsubscribe();
      }
    },
  };
}
