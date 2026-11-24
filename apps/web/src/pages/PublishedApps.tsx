import type { PublishedPageSummary } from "@althius/contracts";
import { Badge, Button, Card, Skeleton } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Check, Copy, ExternalLink, Globe, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../lib/rpc";
import { FormsSection } from "./published-forms-section";

export function PublishedAppsPage() {
  const { t } = useLingui();
  const [pages, setPages] = useState<PublishedPageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const items = await rpc.publishedPages.list(undefined);
      setPages(items);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopy = async (item: PublishedPageSummary) => {
    await navigator.clipboard?.writeText(item.url).catch(() => undefined);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500);
  };

  const handleUnpublish = async (item: PublishedPageSummary) => {
    setPendingId(item.id);
    try {
      const updated = await rpc.publishedPages.unpublish({ id: item.id });
      setPages((prev) => prev.map((p) => (p.id === item.id ? updated : p)));
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      <FormsSection />
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/app"
            aria-label={t`Back`}
            className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
          <div className="flex items-center gap-2">
            <Globe className="size-5 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-lg font-medium text-foreground">
              <Trans>Published apps</Trans>
            </h1>
          </div>
        </div>
      </div>

      {error ? (
        <Card className="p-4 text-sm text-destructive">
          <Trans>Could not load published pages.</Trans>
        </Card>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-56 w-full rounded-lg" />
          ))}
        </div>
      ) : pages.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-foreground">
            <Trans>No published pages</Trans>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            <Trans>Pages published by your assistants appear here.</Trans>
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pages.map((item) => {
            const isLive = item.status === "live";
            return (
              <Card key={item.id} className="flex flex-col overflow-hidden">
                <div className="relative h-36 w-full border-b border-border bg-muted/40">
                  {isLive ? (
                    <iframe
                      src={item.url}
                      title={item.title}
                      sandbox="allow-scripts"
                      loading="lazy"
                      className="h-full w-full border-0 pointer-events-none"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      <Trans>Offline</Trans>
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-medium text-foreground">{item.title}</h2>
                      {item.botName ? (
                        <p className="truncate text-xs text-muted-foreground">{item.botName}</p>
                      ) : null}
                    </div>
                    <Badge variant={isLive ? "secondary" : "outline"} className="shrink-0">
                      {isLive ? t`Live` : t`Offline`}
                    </Badge>
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">{item.url}</p>
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {isLive ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCopy(item)}
                        >
                          {copiedId === item.id ? (
                            <Check className="mr-1.5 size-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
                          )}
                          {copiedId === item.id ? <Trans>Copied</Trans> : <Trans>Copy link</Trans>}
                        </Button>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                          <Trans>Open</Trans>
                        </a>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={pendingId === item.id}
                          onClick={() => void handleUnpublish(item)}
                        >
                          <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                          <Trans>Unpublish</Trans>
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
