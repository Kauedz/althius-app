import type { ReplyNotice } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

/** How often the notices are read again; also on returning to the window. */
const REFRESH_MS = 15_000;

/** Whether the system can show a notice, and the person has not said no to it. */
export function systemNoticesAvailable(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Asks for system notices once, from a gesture of the person's (turning a contact's bell on). */
export function askForSystemNotices(): void {
  if (systemNoticesAvailable() && Notification.permission === "default") {
    void Notification.requestPermission().catch(() => undefined);
  }
}

/**
 * The replies the person is told about, newest first. A reply that arrives while the window is in the background
 * also shows as a system notice, when the person allowed them; the ones there on the first read do not.
 */
export function useReplyNotices(options: {
  describe: (notice: ReplyNotice) => { title: string; body: string };
  onOpen: (notice: ReplyNotice) => void;
}) {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery({
    ...queries.replies.list.queryOptions({ input: { unreadOnly: true } }),
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });
  const seen = useRef<Set<string> | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const items = query.data?.items;

  useEffect(() => {
    if (!items) return;
    const known = seen.current;
    seen.current = new Set(items.map((notice) => notice.id));
    if (!known || !systemNoticesAvailable() || Notification.permission !== "granted") return;
    if (document.hasFocus()) return;
    for (const notice of items) {
      if (notice.read || known.has(notice.id)) continue;
      const text = latest.current.describe(notice);
      const shown = new Notification(text.title, { body: text.body, tag: notice.id });
      shown.onclick = () => {
        window.focus();
        latest.current.onOpen(notice);
        shown.close();
      };
    }
  }, [items]);

  async function read(ids?: string[]) {
    await rpc.replies.read(ids ? { ids } : {});
    await queryClient.invalidateQueries({ queryKey: queries.replies.list.key() });
  }

  return { notices: items ?? [], unread: query.data?.unread ?? 0, read };
}

/** Which contacts of an account the person hears of, and the way to change it. */
export function useContactWatching(accountId: string) {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery(queries.replies.watching.queryOptions({ input: { accountId } }));
  const watching = new Map((query.data ?? []).map((row) => [row.contactId, row.watching]));
  async function watch(contactId: string, next: boolean) {
    if (next) askForSystemNotices();
    await rpc.replies.watch({ contactId, watching: next });
    await queryClient.invalidateQueries({ queryKey: queries.replies.watching.key() });
  }
  return { watching, watch };
}
