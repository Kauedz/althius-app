import type {
  SignalCollector,
  SignalCollectorKind,
  SignalSourceId,
} from "@althius/core/signal-catalog";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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
    "pncp-tenders": t`PNCP tenders`,
    "bndes-operations": t`BNDES financing`,
    "receita-registry": t`Receita Federal registry`,
    "crm-history": t`Account history`,
    lawsuits: t`Lawsuits`,
    debts: t`Active debt`,
    perdcomp: t`Tax offsets`,
    pat: t`Meal voucher registry`,
    fleet: t`Vehicle fleet`,
  };
}

const CHIP = "rounded-full border border-border px-2 py-0.5 text-caption text-muted-foreground ";

/** What a signal uses, in a line of chips: its collector, its price, and whether a person approves each run. */
export function CollectorBadges({
  collector,
  align = "center",
}: {
  collector: SignalCollector;
  /** Centred in the dialog; on a card they line up with its text. */
  align?: "center" | "start";
}) {
  const { t } = useLingui();
  const kinds = useCollectorKindLabels();
  const credits = collector.creditsPerCheck;
  return (
    <div
      className={`flex flex-wrap gap-1.5 ${align === "start" ? "justify-start" : "justify-center"}`}
      data-testid="collector-badges"
    >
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
      <Trans>Sources:</Trans> {collector.sources.map((source) => labels[source]).join(" · ")}
    </p>
  );
}

/**
 * Apify for the signals: connected through Composio, like the other apps. Apify bills the workspace directly, so its
 * sources cost no credits. Owners and admins connect it; everyone sees whether it is there.
 */
export function ApifyConnection({
  connected,
  available,
  canManage,
  onConnect,
}: {
  connected: boolean;
  available: boolean;
  canManage: boolean;
  onConnect: (signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
}) {
  const [state, setState] = useState<"idle" | "waiting" | "pending" | "failed">("idle");
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);

  async function connect() {
    attempt.current?.abort();
    const controller = new AbortController();
    attempt.current = controller;
    setState("waiting");
    try {
      const result = await onConnect(controller.signal);
      if (result !== "aborted") setState(result === "connected" ? "idle" : "pending");
    } catch {
      if (!controller.signal.aborted) setState("failed");
    }
  }

  if (connected) {
    return (
      <p className="flex items-center gap-1.5 text-[13px]" data-testid="apify-connection">
        <CircleCheck aria-hidden="true" className="size-4 text-primary" strokeWidth={1.8} />
        <Trans>Data source connected</Trans>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 text-[13px]" data-testid="apify-connection">
      {!available ? (
        <p className="text-muted-foreground">
          <Trans>This data source is not available on this server.</Trans>
        </p>
      ) : canManage ? (
        <>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            disabled={state === "waiting"}
            onClick={() => void connect()}
          >
            <Trans>Connect data source</Trans>
          </Button>
          <p className="text-muted-foreground">
            {state === "waiting" ? (
              <Trans>Finish connecting in the window that opened.</Trans>
            ) : state === "pending" ? (
              <Trans>The connection is still pending. Check again in a moment.</Trans>
            ) : state === "failed" ? (
              <span role="alert" className="text-destructive">
                <Trans>Could not connect the data source. Try again.</Trans>
              </span>
            ) : (
              <Trans>
                This source bills your account directly; Althius charges no credits for these
                sources.
              </Trans>
            )}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          <Trans>Ask a workspace owner or admin to connect the data source.</Trans>
        </p>
      )}
    </div>
  );
}
