import type { ReplyNotice } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Mic, PhoneIncoming, X } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { formatRelativeTime } from "../../lib/relative-time";
import { rpc } from "../../lib/rpc";
import { ChannelMark } from "../sequences/channel-mark";

/** How many people the bell shows; the rest are in the activity's replies. */
const SHOWN = 5;
/** A page of the replies history, as the server sends it. */
const REPLY_PAGE = 30;

/** What a reply notice says: who replied, and their words, a call or a voice message. */
export function useReplyNoticeText() {
  const { t } = useLingui();
  return (notice: ReplyNotice) => ({
    title: notice.contactName
      ? `${notice.contactName} · ${notice.accountName}`
      : notice.accountName,
    body: notice.call
      ? t`Incoming call`
      : (notice.preview ?? (notice.audio ? t`Voice message` : "")),
  });
}

/** The unread notices of one person: the latest one stands for all of them. */
export type ReplyGroup = { key: string; latest: ReplyNotice; ids: string[] };

/** One line per person, newest first, so a burst of messages reads as one. */
export function groupReplyNotices(notices: readonly ReplyNotice[]): ReplyGroup[] {
  const groups = new Map<string, ReplyGroup>();
  for (const notice of notices) {
    const key = notice.contactId ?? `account:${notice.accountId}`;
    const group = groups.get(key);
    if (group) group.ids.push(notice.id);
    else groups.set(key, { key, latest: notice, ids: [notice.id] });
  }
  return [...groups.values()];
}

export function ReplyNoticeMark({ notice }: { notice: ReplyNotice }) {
  if (notice.call) return <PhoneIncoming size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (notice.audio && !notice.preview)
    return <Mic size={14} strokeWidth={1.8} aria-hidden="true" />;
  return notice.channel && notice.channel !== "phone" ? (
    <ChannelMark channel={notice.channel} size={14} />
  ) : null;
}

/**
 * The unread replies of the contacts the person follows, under the bell, one line per person. Opening or dismissing
 * one marks it read and takes it off; it stays in the activity's replies.
 */
export function ReplyNoticeList({
  notices,
  onOpen,
  onDismiss,
  onClearAll,
}: {
  /** The unread notices, newest first. */
  notices: ReplyNotice[];
  onOpen: (group: ReplyGroup) => void;
  onDismiss: (group: ReplyGroup) => void;
  onClearAll: () => void;
}) {
  const { t } = useLingui();
  const text = useReplyNoticeText();
  const groups = groupReplyNotices(notices);
  if (groups.length === 0) return null;
  return (
    <section data-testid="reply-notices" className="space-y-1">
      <div className="flex justify-end">
        <Button variant="ghost" size="xs" onClick={onClearAll}>
          <Trans>Clear all</Trans>
        </Button>
      </div>
      <ul className="m-0 list-none space-y-0.5 p-0">
        {groups.slice(0, SHOWN).map((group) => {
          const { title, body } = text(group.latest);
          return (
            <li key={group.key} className="group/reply relative">
              <button
                type="button"
                onClick={() => onOpen(group)}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg py-1.5 ps-2 pe-8 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="mt-0.5 shrink-0 text-muted-foreground">
                  <ReplyNoticeMark notice={group.latest} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground">
                    {title}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{body}</span>
                </span>
                <span className="mt-0.5 flex shrink-0 flex-col items-end gap-1 text-[11px] text-muted-foreground tabular-nums">
                  {formatRelativeTime(group.latest.createdAt)}
                  {group.ids.length > 1 ? (
                    <span className="rounded-full bg-primary px-1.5 text-[10px] leading-4 font-medium text-primary-foreground">
                      {group.ids.length}
                    </span>
                  ) : null}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t`Dismiss`}
                onClick={() => onDismiss(group)}
                className="absolute end-1 top-1.5 text-muted-foreground"
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every reply the person was told about, newest first, read or not, a page at a time. */
export function ReplyHistory({ onOpen }: { onOpen: (notice: ReplyNotice) => void }) {
  const queries = useSpaceQueries();
  const first = useQuery(queries.replies.list.queryOptions({ input: {} }));
  const [older, setOlder] = useState<ReplyNotice[]>([]);
  const [end, setEnd] = useState(false);
  const [loading, setLoading] = useState(false);
  const text = useReplyNoticeText();
  const items = [...(first.data?.items ?? []), ...older];
  const pageFull = (first.data?.items.length ?? 0) >= REPLY_PAGE;

  async function loadOlder() {
    const last = items.at(-1);
    if (!last) return;
    setLoading(true);
    try {
      const page = await rpc.replies.list({ before: last.createdAt });
      setOlder((current) => [...current, ...page.items]);
      if (page.items.length < REPLY_PAGE) setEnd(true);
    } finally {
      setLoading(false);
    }
  }

  if (first.isPending) return null;
  if (items.length === 0) {
    return (
      <p className="px-3 py-6 text-[13px] text-muted-foreground">
        <Trans>No replies yet</Trans>
      </p>
    );
  }
  return (
    <div data-testid="reply-history" className="space-y-1">
      <ul className="m-0 list-none space-y-0.5 p-0">
        {items.map((notice) => {
          const { title, body } = text(notice);
          return (
            <li key={notice.id}>
              <button
                type="button"
                onClick={() => onOpen(notice)}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="mt-0.5 shrink-0 text-muted-foreground">
                  <ReplyNoticeMark notice={notice} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground">
                    {title}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{body}</span>
                </span>
                <span className="mt-0.5 flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                  {formatRelativeTime(notice.createdAt)}
                  {notice.read ? null : (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pageFull && !end ? (
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={loading}
          onClick={() => void loadOlder().catch(() => undefined)}
        >
          <Trans>Load more</Trans>
        </Button>
      ) : null}
    </div>
  );
}
