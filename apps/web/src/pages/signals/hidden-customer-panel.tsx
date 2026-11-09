import type { ProbeSendError, ProbeVerdict, SignalProbe } from "@althius/contracts";
import { Badge, Button, Input, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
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
    no_whatsapp: t`No WhatsApp on this number. No credit was used; try another number.`,
    invalid_phone: t`Enter a number with area code, such as 11 91234-5678.`,
  };
}

function useStatusLabels(): Record<SignalProbe["status"], string> {
  const { t } = useLingui();
  return {
    proposed: t`Waiting for approval`,
    no_whatsapp: t`No WhatsApp on this number`,
    sent: t`Sent, waiting for a reply`,
    replied: t`Replied`,
    scored: t`Scored`,
    rejected: t`Discarded`,
    failed: t`Not sent`,
  };
}

/** A wait as people read it: "3 s", "12 min", "2 h 10 min". */
function useWait(): (seconds: number) => string {
  const { t } = useLingui();
  return (seconds) => {
    if (seconds < 60) return t`${seconds} s`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return t`${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? t`${hours} h ${rest} min` : t`${hours} h`;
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

/**
 * A draft waiting for a person: the text and the number can be changed before it goes out. The number is checked on
 * WhatsApp first; one without it is set aside, free, until another number is given.
 */
function ProposedProbe({
  probe,
  onApprove,
  onReject,
}: {
  probe: SignalProbe;
  onApprove: (message: string, phone?: string) => Promise<ProbeSendError | null>;
  onReject: () => Promise<void>;
}) {
  const { t } = useLingui();
  const errors = useSendErrorLabels();
  const [message, setMessage] = useState(probe.message);
  const [phone, setPhone] = useState(probe.toPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phoneId = useId();
  const noWhatsApp = probe.status === "no_whatsapp";
  const otherNumber = phone.replace(/\D/g, "") !== probe.toPhone;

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{probe.accountName}</span>
        {noWhatsApp ? (
          <Badge variant="destructive">
            <Trans>No WhatsApp on this number</Trans>
          </Badge>
        ) : null}
      </div>
      <Textarea
        aria-label={t`Message to ${probe.accountName}`}
        value={message}
        maxLength={600}
        rows={3}
        onChange={(event) => setMessage(event.target.value)}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={phoneId} className="text-[13px] text-muted-foreground">
          {noWhatsApp ? (
            <Trans>Another WhatsApp number for this company</Trans>
          ) : (
            <Trans>Company WhatsApp number</Trans>
          )}
        </label>
        <Input
          id={phoneId}
          inputMode="tel"
          autoComplete="off"
          className="tabular-nums"
          value={phone}
          maxLength={40}
          aria-invalid={noWhatsApp && !otherNumber ? true : undefined}
          onChange={(event) => setPhone(event.target.value)}
        />
      </div>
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
          disabled={busy || !message.trim() || !phone.trim() || (noWhatsApp && !otherNumber)}
          onClick={() =>
            void act(() => onApprove(message.trim(), otherNumber ? phone.trim() : undefined))
          }
        >
          <Trans>Approve and send</Trans>
        </Button>
      </div>
    </li>
  );
}

/** What the test showed: a bot in front of the lead, how long a person took, and whether the answer was generic. */
function ProbeOutcome({ score }: { score: NonNullable<SignalProbe["score"]> }) {
  const { t } = useLingui();
  const wait = useWait();
  if (score.replies === 0 || score.firstReplyMinutes === null) return <>{t`No reply in 24 h`}</>;
  // Scores from before the bot check only kept the first reply.
  if (score.automated === undefined) {
    return (
      <>
        {t`First reply in ${score.firstReplyMinutes} min · quality ${score.quality ?? "-"}/5`}
        {score.followedUp ? ` · ${t`followed up`}` : ""}
      </>
    );
  }
  const parts: string[] = [];
  if (score.automated) {
    parts.push(
      typeof score.firstAutoReplySeconds === "number"
        ? t`Bot replied in ${wait(score.firstAutoReplySeconds)}`
        : t`Bot replied`,
    );
  }
  const human =
    typeof score.firstHumanReplySeconds === "number" ? wait(score.firstHumanReplySeconds) : null;
  if (score.automated) parts.push(human ? t`human in ${human}` : t`no human in 24 h`);
  else parts.push(human ? t`Human replied in ${human}` : t`No human in 24 h`);
  if (score.personalized === false) parts.push(t`not personalized`);
  if (score.quality !== null) parts.push(t`quality ${score.quality}/5`);
  if (score.followedUp) parts.push(t`followed up`);
  return <>{parts.join(" · ")}</>;
}

/** Good, average or poor service, from the quality of the answer. */
function useVerdictLabels(): Record<ProbeVerdict, string> {
  const { t } = useLingui();
  return { good: t`Good service`, average: t`Average service`, poor: t`Poor service` };
}

/** What the company wrote back, each message with how long it took and whether a bot or a person sent it. */
function ProbeReplies({ replies }: { replies: SignalProbe["replies"] }) {
  const { t } = useLingui();
  const wait = useWait();
  return (
    <ul aria-label={t`Replies`} className="flex flex-col gap-1.5">
      {replies.slice(0, 3).map((reply) => (
        <li key={reply.at} className="rounded-md bg-muted/40 px-2.5 py-1.5 text-[13px]">
          <span className="mr-2 text-xs text-muted-foreground tabular-nums">
            {reply.secondsAfter === null ? "" : `${wait(reply.secondsAfter)} · `}
            {reply.automatic ? t`Bot` : t`Person`}
          </span>
          <span className="line-clamp-3 whitespace-pre-line">{reply.text}</span>
        </li>
      ))}
    </ul>
  );
}

function ProbeResult({ probe }: { probe: SignalProbe }) {
  const status = useStatusLabels();
  const verdicts = useVerdictLabels();
  const { t } = useLingui();
  const score = probe.score;
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{probe.accountName}</span>
        <span className="flex items-center gap-2">
          {score?.automated ? (
            <Badge variant="destructive" title={score.automationEvidence ?? undefined}>
              <Trans>Automated service</Trans>
            </Badge>
          ) : null}
          {score?.verdict ? (
            <Badge variant={score.verdict === "good" ? "secondary" : "outline"}>
              {verdicts[score.verdict]}
            </Badge>
          ) : null}
          <span className="text-[13px] text-muted-foreground">{status[probe.status]}</span>
        </span>
      </div>
      {score ? (
        <p className="text-muted-foreground tabular-nums" data-testid="probe-outcome">
          <ProbeOutcome score={score} />
        </p>
      ) : null}
      {score && score.replies > 0 && score.conversive !== undefined ? (
        <p className="text-[13px] text-muted-foreground" data-testid="probe-conversion">
          {score.conversive
            ? t`Conversive: asked about the need or offered a next step`
            : t`Simple: informs and does not move the lead toward a sale`}
        </p>
      ) : null}
      {probe.replies.length > 0 ? <ProbeReplies replies={probe.replies} /> : null}
      {score?.automated && score.automationEvidence ? (
        <p className="text-[13px] text-muted-foreground">
          <Trans>Gave it away: {score.automationEvidence}</Trans>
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
  const open = (probe: SignalProbe) =>
    probe.status === "proposed" || probe.status === "no_whatsapp";
  const proposed = setup.probes.filter(open);
  const results = setup.probes.filter((probe) => !open(probe));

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
                onApprove={(message, phone) => approve(probe.id, message, phone)}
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
