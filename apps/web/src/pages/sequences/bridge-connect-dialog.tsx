import type { MatrixLoginState, SequenceChannel } from "@althius/contracts";
import { WHATSAPP_LINE_IS_PERSONAL } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { QRCodeSVG } from "qrcode.react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { errorCode } from "../../lib/user-error";
import { useChannelLabels } from "./sequence-labels";

/** What the dialog asks of the server: start a login, answer it, wait for its next step, give it up. */
export interface BridgeApi {
  start(channel: SequenceChannel): Promise<MatrixLoginState>;
  submit(
    channel: SequenceChannel,
    loginId: string,
    stepId: string,
    values: Record<string, string>,
  ): Promise<MatrixLoginState>;
  wait(channel: SequenceChannel, loginId: string, stepId: string): Promise<MatrixLoginState>;
  cancel(channel: SequenceChannel, loginId: string): Promise<void>;
}

type Qr = Extract<MatrixLoginState, { status: "qr" }>;
type InputStep = Extract<MatrixLoginState, { status: "input" }>;

/**
 * Connects the person's own account through the bridge. Nothing starts until they accept that the connection is
 * unofficial and the network may block the account. Then the network asks its own way: a code to scan, refreshed as
 * it changes, or fields to fill in (an e-mail and a password, a verification code). What is typed goes to the
 * server once and is not kept on this screen.
 */
/** What the person is told when the server refused for a reason they can fix. */
function refusalText(error: unknown): string | null {
  return errorCode(error) === WHATSAPP_LINE_IS_PERSONAL
    ? t`This number is already someone's own WhatsApp here. Scan with another number, one set aside for the bots.`
    : null;
}

export function BridgeConnectDialog({
  channel,
  open,
  onOpenChange,
  api,
  onConnected,
  title,
  notice,
}: {
  channel: SequenceChannel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: BridgeApi;
  onConnected: () => void;
  /** Replaces the channel's name in the title. */
  title?: string;
  /** Replaces the warning shown before the connection starts. */
  notice?: ReactNode;
}) {
  const labels = useChannelLabels();
  const [step, setStep] = useState<Qr | InputStep | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A refusal the person can act on says what to do; anything else is the plain failure.
  const [refusal, setRefusal] = useState<string | null>(null);
  // The login to give up when the dialog closes before it finished.
  const unfinished = useRef<string | null>(null);
  // What the wait loop calls, read when it is needed, so a new function from the parent never restarts the loop.
  const latest = useRef({ api, onConnected, onOpenChange });
  useEffect(() => {
    latest.current = { api, onConnected, onOpenChange };
  });

  /** Moves to what the server says comes next. */
  function follow(next: MatrixLoginState) {
    setValues({});
    if (next.status === "qr" || next.status === "input") {
      unfinished.current = next.loginId;
      setStep(next);
    } else if (next.status === "connected") {
      unfinished.current = null;
      onConnected();
      onOpenChange(false);
    }
  }

  const scanning = step?.status === "qr" ? step : null;
  useEffect(() => {
    if (!scanning) return;
    let live = true;
    let current = scanning;
    (async () => {
      while (live) {
        const next = await latest.current.api.wait(channel, current.loginId, current.stepId);
        if (!live) return;
        if (next.status === "connected") {
          unfinished.current = null;
          latest.current.onConnected();
          latest.current.onOpenChange(false);
          return;
        }
        if (next.status === "qr") {
          current = next;
          setStep(next);
        } else if (next.status === "input") {
          setStep(next);
          return;
        }
      }
    })().catch((error: unknown) => {
      if (!live) return;
      setRefusal(refusalText(error));
      setFailed(true);
    });
    return () => {
      live = false;
    };
    // Only the login itself restarts the wait; a refreshed code keeps the same loop going.
  }, [scanning?.loginId, channel]);

  function close(next: boolean) {
    if (!next) {
      if (unfinished.current) void api.cancel(channel, unfinished.current).catch(() => undefined);
      unfinished.current = null;
      setStep(null);
      setValues({});
      setFailed(false);
    }
    onOpenChange(next);
  }

  async function run(action: () => Promise<MatrixLoginState>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setRefusal(null);
    try {
      follow(await action());
    } catch (error) {
      // A refused answer (a wrong password) leaves the form for another try, without what was typed.
      setValues({});
      setRefusal(refusalText(error));
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (step?.status !== "input") return;
    const answered = step;
    void run(() => api.submit(channel, answered.loginId, answered.stepId, values));
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title ?? labels[channel]}</DialogTitle>
        </DialogHeader>
        {step?.status === "qr" ? (
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-lg bg-white p-3">
              <QRCodeSVG value={step.qr} size={208} role="img" aria-label={labels[channel]} />
            </div>
            <p className="text-sm text-muted-foreground">
              <Trans>Scan with your phone</Trans>
            </p>
          </div>
        ) : null}
        {step?.status === "input" ? (
          <form id="bridge-login" onSubmit={submit} className="flex flex-col gap-3">
            {step.fields.map((field) => (
              <Input
                key={field.id}
                aria-label={field.label}
                placeholder={field.label}
                type={field.secret ? "password" : "text"}
                autoComplete="off"
                value={values[field.id] ?? ""}
                onChange={(event) => setValues({ ...values, [field.id]: event.target.value })}
              />
            ))}
          </form>
        ) : null}
        {step === null && notice ? notice : null}
        {step === null && !notice ? (
          <p className="text-sm">
            <Trans>
              This connection is unofficial. The network may limit or block accounts that send
              automatic messages or many at once. You use it at your own risk, and Althius is not
              responsible for blocks.
            </Trans>
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            {refusal ?? <Trans>Couldn't do it. Try again.</Trans>}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            <Trans>Cancel</Trans>
          </Button>
          {step === null ? (
            <Button disabled={busy} onClick={() => void run(() => api.start(channel))}>
              <Trans>I understand, connect</Trans>
            </Button>
          ) : null}
          {step?.status === "input" ? (
            <Button
              type="submit"
              form="bridge-login"
              disabled={busy || step.fields.some((field) => !values[field.id]?.trim())}
            >
              <Trans>Connect</Trans>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
