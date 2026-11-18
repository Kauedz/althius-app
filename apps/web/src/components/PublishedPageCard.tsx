import {
  type PublishedPageArtifactPayload,
  PublishedPageArtifactPayloadSchema,
} from "@althius/contracts";
import { PUBLISHED_PAGE_ARTIFACT_MIME_TYPE } from "@althius/core";
import { Badge, Button, Card, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Copy, ExternalLink, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import type { ArtifactTarget } from "../lib/artifact-open";
import { fetchArtifactBytes } from "../lib/artifact-open";

export function isPublishedPageArtifact(name: string, mimeType?: string): boolean {
  return mimeType === PUBLISHED_PAGE_ARTIFACT_MIME_TYPE || name.endsWith(".althius-published.json");
}

function parsePublishedPayload(bytes: Uint8Array): PublishedPageArtifactPayload | null {
  try {
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    const parsed = PublishedPageArtifactPayloadSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function PublishedPageCard({
  target,
  artifactId,
  name,
}: {
  target: ArtifactTarget;
  artifactId: string;
  name: string;
}) {
  const { t } = useLingui();
  const [payload, setPayload] = useState<PublishedPageArtifactPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void fetchArtifactBytes(target, artifactId)
      .then((bytes) => {
        if (cancelled) return;
        const parsed = parsePublishedPayload(bytes);
        if (!parsed) {
          setFailed(true);
          return;
        }
        setPayload(parsed);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, artifactId]);

  const handleCopy = async () => {
    if (!payload) return;
    await navigator.clipboard?.writeText(payload.url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (loading) {
    return (
      <Card className="flex max-w-md items-center gap-2 p-3 text-xs text-muted-foreground">
        <Spinner className="size-3.5" />
        <span>{name}</span>
      </Card>
    );
  }

  if (failed || !payload) {
    return (
      <Card className="max-w-md p-3 text-xs text-muted-foreground">
        <Trans>Could not load published page details.</Trans>
      </Card>
    );
  }

  return (
    <Card className="max-w-md space-y-2.5 p-3.5" data-testid="published-page-card">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate text-sm font-medium text-foreground">{payload.title}</span>
        </div>
        <Badge variant={payload.status === "live" ? "secondary" : "outline"} className="shrink-0">
          {payload.status === "live" ? t`Live` : t`Offline`}
        </Badge>
      </div>
      <p className="truncate font-mono text-xs text-muted-foreground">{payload.url}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy()}>
          {copied ? (
            <Check className="mr-1.5 size-3.5" aria-hidden="true" />
          ) : (
            <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          {copied ? <Trans>Copied</Trans> : <Trans>Copy link</Trans>}
        </Button>
        <a
          href={payload.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          <Trans>Open</Trans>
        </a>
      </div>
    </Card>
  );
}
