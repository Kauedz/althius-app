import type { AnnouncementDto } from "@althius/contracts";
import { Badge, Button, Card, Skeleton } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Bell, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../lib/rpc";

export function AnnouncementsPage() {
  const { t } = useLingui();
  const [items, setItems] = useState<AnnouncementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const rows = await rpc.announcements.list({ includeDismissed: true });
      setItems(rows);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleDismiss = async (item: AnnouncementDto) => {
    if (item.dismissed) {
      await rpc.announcements.restore({ id: item.id });
      setItems((prev) => prev.map((a) => (a.id === item.id ? { ...a, dismissed: false } : a)));
    } else {
      await rpc.announcements.dismiss({ id: item.id });
      setItems((prev) => prev.map((a) => (a.id === item.id ? { ...a, dismissed: true } : a)));
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-6">
      <div className="flex items-center gap-3">
        <Link
          to="/app"
          aria-label={t`Back`}
          className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Link>
        <div className="flex items-center gap-2">
          <Bell className="size-5 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-lg font-semibold text-foreground">
            <Trans>Updates</Trans>
          </h1>
        </div>
      </div>

      {error ? (
        <Card className="p-4 text-sm text-destructive">
          <Trans>Could not load updates.</Trans>
        </Card>
      ) : loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      ) : items.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          <Trans>No updates right now.</Trans>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.id} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {item.label ? <Badge variant="secondary">{item.label}</Badge> : null}
                    <h2 className="text-sm font-medium text-foreground">{item.title}</h2>
                  </div>
                  <p className="text-sm text-muted-foreground">{item.body}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void toggleDismiss(item)}
                >
                  {item.dismissed ? <Trans>Show again</Trans> : <Trans>Dismiss</Trans>}
                </Button>
              </div>
              {item.ctaUrl ? (
                <a
                  href={item.ctaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-foreground underline-offset-4 hover:underline"
                >
                  <span>{item.ctaLabel ?? t`Read more`}</span>
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
