import type { AnnouncementDto } from "@althius/contracts";
import { Badge, Button, Card } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ExternalLink, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { getAnnouncementsEnabled, subscribeAnnouncementsEnabled } from "../lib/bootstrap";
import { rpc } from "../lib/rpc";

export type AnnouncementsState = ReturnType<typeof useAnnouncements>;

/** Undismissed announcements, fetched once; `skip` lets a parent that already owns the list pass it down. */
export function useAnnouncements(skip = false) {
  const enabled = useSyncExternalStore(
    subscribeAnnouncementsEnabled,
    getAnnouncementsEnabled,
    () => false,
  );
  const [items, setItems] = useState<AnnouncementDto[]>([]);

  useEffect(() => {
    if (skip) return;
    if (!enabled) {
      setItems([]);
      return;
    }
    let cancelled = false;
    void rpc.announcements
      .list({ includeDismissed: false })
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, skip]);

  const dismiss = async (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    await rpc.announcements.dismiss({ id }).catch(() => undefined);
  };

  return { enabled, items, dismiss } as const;
}

export function AnnouncementCard({ state }: { state?: AnnouncementsState } = {}) {
  const { t } = useLingui();
  const own = useAnnouncements(Boolean(state));
  const { enabled, items, dismiss } = state ?? own;

  if (!enabled || items.length === 0) return null;
  const current = items[0];
  if (!current) return null;

  return (
    <Card className="mx-2 mb-2 space-y-2 p-3 text-xs" data-testid="announcement-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          {current.label ? (
            <Badge variant="neutral" className="text-[11px]">
              {current.label}
            </Badge>
          ) : null}
          <p className="font-medium text-foreground">{current.title}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 shrink-0 text-muted-foreground"
          aria-label={t`Dismiss`}
          onClick={() => void dismiss(current.id)}
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-muted-foreground">{current.body}</p>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        {current.ctaUrl ? (
          <a
            href={current.ctaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
          >
            <span>{current.ctaLabel ?? t`Read more`}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        ) : (
          <span />
        )}
        <Link
          to="/app/announcements"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <Trans>Updates</Trans>
        </Link>
      </div>
    </Card>
  );
}
