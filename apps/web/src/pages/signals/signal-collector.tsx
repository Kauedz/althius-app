import type {
  SignalCollector,
  SignalCollectorKind,
  SignalSourceId,
} from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES } from "@althius/core/signal-catalog";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";

export function useCollectorKindLabels(): Record<SignalCollectorKind, string> {
  const { t } = useLingui();
  return {
    treg: t`Althius intelligence`,
    connector: t`Connector`,
    "active-probe": t`Active test`,
    internal: t`Your data`,
    "public-free": t`Public data`,
  };
}

export function useSourceLabels(): Record<SignalSourceId, string> {
  const { t } = useLingui();
  return {
    news: t`News`,
    web: t`Web`,
    serp: t`Google results`,
    "linkedin-jobs": t`LinkedIn jobs`,
    "company-jobs": t`Careers page`,
    "linkedin-posts": t`LinkedIn posts`,
    "meta-ads": t`Meta ads`,
    "google-ads": t`Google ads`,
    "linkedin-ads": t`LinkedIn ads`,
    "maps-reviews": t`Google Maps reviews`,
    instagram: "Instagram",
    facebook: "Facebook",
    youtube: "YouTube",
    spotify: "Spotify",
    "reclame-aqui": "Reclame Aqui",
    "gupy-jobs": "Gupy",
  };
}

const CHIP =
  "rounded-full border border-border px-2 py-0.5 text-caption tracking-wide text-muted-foreground uppercase";

/** What a signal uses, in a line of chips: its collector, its price, and whether a person approves each run. */
export function CollectorBadges({ collector }: { collector: SignalCollector }) {
  const { t } = useLingui();
  const kinds = useCollectorKindLabels();
  const credits = collector.creditsPerCheck;
  return (
    <div className="flex flex-wrap justify-center gap-1.5" data-testid="collector-badges">
      <span className={CHIP}>{kinds[collector.kind]}</span>
      {collector.availability === "soon" ? (
        <span className={CHIP}>{t`Soon`}</span>
      ) : collector.availability === "beta" ? (
        <span className={CHIP}>{t`Beta`}</span>
      ) : null}
      {credits > 0 && collector.availability !== "soon" ? (
        <span className={CHIP}>
          {collector.kind === "active-probe"
            ? t`${credits} credits per test`
            : credits === 1
              ? t`${credits} credit per account`
              : t`${credits} credits per account`}
        </span>
      ) : null}
      {collector.requiresApproval ? <span className={CHIP}>{t`Approval`}</span> : null}
    </div>
  );
}

/** The sources a signal checks, by name, with the ones that come through a connector marked. */
export function CollectorSources({ collector }: { collector: SignalCollector }) {
  const labels = useSourceLabels();
  if (collector.sources.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      <Trans>Sources:</Trans>{" "}
      {collector.sources
        .map((source) =>
          SIGNAL_SOURCES[source].via === "apify" ? `${labels[source]} (Apify)` : labels[source],
        )
        .join(" · ")}
    </p>
  );
}

/**
 * Adds the workspace's own Apify key. Apify bills the workspace directly, so these sources cost no credits. The key
 * is checked, kept encrypted, and never shown again.
 */
export function ApifyKeyDialog({
  open,
  canManage,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (token: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !token.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(token.trim());
      setToken("");
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Connect Apify</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Some sources, like Reclame Aqui and Gupy, are read through your own Apify account.
              Apify bills you directly; Althius charges no credits for them.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        {canManage ? (
          <form id="apify-key" onSubmit={save} className="flex flex-col gap-2">
            <Input
              type="password"
              autoComplete="off"
              aria-label={t`Apify API token`}
              placeholder={t`Apify API token`}
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
            <p className="text-[13px] text-muted-foreground">
              <Trans>In Apify: Settings › API & Integrations.</Trans>
            </p>
            {failed ? (
              <p role="alert" className="text-[13px] text-destructive">
                <Trans>Could not verify this key</Trans>
              </p>
            ) : null}
          </form>
        ) : (
          <p className="text-sm">
            <Trans>Ask the workspace owner to connect Apify.</Trans>
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            <Trans>Cancel</Trans>
          </Button>
          {canManage ? (
            <Button type="submit" form="apify-key" disabled={busy || !token.trim()}>
              <Trans>Save</Trans>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
