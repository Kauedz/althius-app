import type { ReplyNotice } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { PhoneIncoming } from "lucide-react";
import { formatRelativeTime } from "../../lib/relative-time";
import { ChannelMark } from "../sequences/channel-mark";

/** How many of the latest replies the bell shows. */
const SHOWN = 5;

/** What a reply notice says: who replied, and their words or that they called. */
export function useReplyNoticeText() {
  const { t } = useLingui();
  return (notice: ReplyNotice) => ({
    title: notice.contactName
      ? `${notice.contactName} · ${notice.accountName}`
      : notice.accountName,
    body: notice.call ? t`Incoming call` : (notice.preview ?? ""),
  });
}

/** The latest replies of the contacts the person follows, under the bell. Opening one marks it read. */
export function ReplyNoticeList({
  notices,
  unread,
  onOpen,
  onReadAll,
}: {
  notices: ReplyNotice[];
  unread: number;
  onOpen: (notice: ReplyNotice) => void;
  onReadAll: () => void;
}) {
  const text = useReplyNoticeText();
  if (notices.length === 0) return null;
  return (
    <section data-testid="reply-notices" className="space-y-1">
      {unread > 0 ? (
        <div className="flex justify-end">
          <Button variant="ghost" size="xs" onClick={onReadAll}>
            <Trans>Mark all as read</Trans>
          </Button>
        </div>
      ) : null}
      <ul className="m-0 list-none space-y-0.5 p-0">
        {notices.slice(0, SHOWN).map((notice) => {
          const { title, body } = text(notice);
          return (
            <li key={notice.id}>
              <button
                type="button"
                data-unread={!notice.read || undefined}
                onClick={() => onOpen(notice)}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="mt-0.5 shrink-0 text-muted-foreground">
                  {notice.call ? (
                    <PhoneIncoming size={14} strokeWidth={1.8} aria-hidden="true" />
                  ) : notice.channel && notice.channel !== "phone" ? (
                    <ChannelMark channel={notice.channel} size={14} />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-[13px]",
                      notice.read ? "text-foreground/80" : "font-medium text-foreground",
                    )}
                  >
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
    </section>
  );
}
