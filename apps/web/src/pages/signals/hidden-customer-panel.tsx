import type { ProbeSendError, SignalProbe } from "@althius/contracts";
import { Button, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useProbeSetup } from "../../lib/signals/use-signal-setup";
import { BridgeConnectDialog } from "../sequences/bridge-connect-dialog";

function useSendErrorLabels(): Record<ProbeSendError, string> {
  const { t } = useLingui();
  return {
    not_found: t`This test no longer exists.`,
    not_proposed: t`This test was already handled.`,
    no_probe_account: t`Connect the test WhatsApp first.`,
    monthly_limit: t`The month's tests are used up.`,
    account_cooldown: t`This company was tested in the last 90 days.`,
    no_credits: t`Not enough credits.`,
    send_failed: t`The message did not go out. Try again.`,
  };
}

function useStatusLabels(): Record<SignalProbe["status"], string> {
  const { t } = useLingui();
  return {
    proposed: t`Waiting for approval`,
    sent: t`Sent, waiting for a reply`,
    replied: t`Replied`,
    scored: t`Scored`,
    rejected: t`Discarded`,
    failed: t`Not sent`,
  };
}

/** The warning shown before the test WhatsApp is connected, and on the panel while it is not. */
export function ProbeNotice() {
  return (
    <div
      role="note"
      className="flex gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm"
      data-testid="probe-notice"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} />
      <div className="flex flex-col gap-1.5">
        <p>
          <Trans>
            Connect a personal WhatsApp number, not a business one, so the company does not suspect
            the test. This number is only used for these tests, never for sequences.
          </Trans>
        </p>
        <p className="text-muted-foreground">
          <Trans>
            The connection is unofficial and WhatsApp may limit or block the number. Use it
            responsibly and in line with the LGPD: one short, real question per company.
          </Trans>
        </p>
      </div>
    </div>
  );
}

/** A draft waiting for a person: the text can be edited before it goes out. */
function ProposedProbe({
  probe,
  onApprove,
  onReject,
}: {
  probe: SignalProbe;
  onApprove: (message: string) => Promise<ProbeSendError | null>;
  onReject: () => Promise<void>;
}) {
  const { t } = useLingui();
  const errors = useSendErrorLabels();
  const [message, setMessage] = useState(probe.message);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: () => Promise<ProbeSendError | null>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const failed = await action();
      if (failed) setError(errors[failed]);
    } catch {
      setError(t`Couldn't do it. Try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{probe.accountName}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">+{probe.toPhone}</span>
      </div>
      <Textarea
        aria-label={t`Message to ${probe.accountName}`}
        value={message}
        maxLength={600}
        rows={3}
        onChange={(event) => setMessage(event.target.value)}
      />
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await onReject();
              return null;
            })
          }
        >
          <Trans>Discard</Trans>
        </Button>
        <Button
          size="sm"
          disabled={busy || !message.trim()}
          onClick={() => void act(() => onApprove(message.trim()))}
        >
          <Trans>Approve and send</Trans>
        </Button>
      </div>
    </li>
  );
}

function ProbeResult({ probe }: { probe: SignalProbe }) {
  const { t } = useLingui();
  const status = useStatusLabels();
  const score = probe.score;
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{probe.accountName}</span>
        <span className="text-[13px] text-muted-foreground">{status[probe.status]}</span>
      </div>
      {score ? (
        <p className="text-muted-foreground">
          {score.firstReplyMinutes === null
            ? t`No reply`
            : t`First reply in ${score.firstReplyMinutes} min · quality ${score.quality ?? "-"}/5`}
          {score.followedUp ? ` · ${t`followed up`}` : ""}
        </p>
      ) : null}
      {probe.summary ? <p>{probe.summary}</p> : null}
    </li>
  );
}

/**
 * The hidden-customer test: the WhatsApp the tests go out of, connected through the same bridge as the sequences
 * but kept apart from them; the month's quota; and each draft a bot wrote, waiting for a person to approve it.
 */
export function HiddenCustomerPanel({
  onDraftNow,
}: {
  /** Asks the monitor's bot to write drafts now; absent until the signal is monitored. */
  onDraftNow?: (() => Promise<void>) | undefined;
}) {
  const { t } = useLingui();
  const { setup, bridge, approve, reject, disconnect, reload } = useProbeSetup(true);
  const [connecting, setConnecting] = useState(false);
  const [drafting, setDrafting] = useState(false);
  if (!setup) return null;
  const connected = setup.connectedAt !== null;
  const proposed = setup.probes.filter((probe) => probe.status === "proposed");
  const results = setup.probes.filter((probe) => probe.status !== "proposed");

  return (
    <section aria-label={t`Hidden customer`} className="flex flex-col gap-3">
      {connected ? null : <ProbeNotice />}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          {connected ? (
            <Trans>Test WhatsApp connected</Trans>
          ) : setup.bridged ? (
            <Trans>No test WhatsApp connected</Trans>
          ) : (
            <Trans>WhatsApp is not available on this server.</Trans>
          )}
        </span>
        {connected ? (
          <Button variant="outline" size="sm" onClick={() => void disconnect()}>
            <Trans>Disconnect</Trans>
          </Button>
        ) : setup.bridged ? (
          <Button size="sm" onClick={() => setConnecting(true)}>
            <Trans>Connect WhatsApp</Trans>
          </Button>
        ) : null}
      </div>
      <p className="text-[13px] text-muted-foreground tabular-nums">
        {t`${setup.usedThisMonth} of ${setup.monthlyLimit} tests this month · ${setup.creditsPerTest} credits per test · each company once every 90 days`}
      </p>
      {onDraftNow ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={drafting}
          onClick={() => {
            setDrafting(true);
            void onDraftNow().finally(() => setDrafting(false));
          }}
        >
          <Trans>Write drafts now</Trans>
        </Button>
      ) : null}
      {proposed.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-label tracking-wide uppercase">
            <Trans>To approve</Trans>
          </h3>
          <ul className="flex flex-col gap-2">
            {proposed.map((probe) => (
              <ProposedProbe
                key={probe.id}
                probe={probe}
                onApprove={(message) => approve(probe.id, message)}
                onReject={() => reject(probe.id)}
              />
            ))}
          </ul>
        </div>
      ) : null}
      {results.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {results.map((probe) => (
            <ProbeResult key={probe.id} probe={probe} />
          ))}
        </ul>
      ) : null}
      <BridgeConnectDialog
        channel="whatsapp"
        open={connecting}
        onOpenChange={setConnecting}
        api={bridge}
        onConnected={() => void reload()}
        title={t`Test WhatsApp`}
        notice={<ProbeNotice />}
      />
    </section>
  );
}
