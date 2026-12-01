import type { MatrixLoginState, SequenceChannel } from "@althius/contracts";
import {
  LINKEDIN_COOKIES_INVALID,
  LINKEDIN_COOKIES_REJECTED,
  LINKEDIN_LOGIN_BLOCKED,
  WHATSAPP_LINE_IS_PERSONAL,
} from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { QRCodeSVG } from "qrcode.react";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { errorCode } from "../../lib/user-error";
import { useChannelLabels } from "./sequence-labels";

export type BridgeLoginFlow = "qr" | "password" | "cookies";

/** What the dialog asks of the server: start a login, answer it, wait for its next step, give it up. */
export interface BridgeApi {
  start(channel: SequenceChannel, flow?: BridgeLoginFlow): Promise<MatrixLoginState>;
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
function useRefusalText() {
  const { t } = useLingui();
  return (error: unknown): string | null => {
    const code = errorCode(error);
    if (code === WHATSAPP_LINE_IS_PERSONAL) {
      return t`This number is already someone's own WhatsApp here. Scan with another number, one set aside for the bots.`;
    }
    if (code === LINKEDIN_COOKIES_INVALID) {
      return t`Missing li_at or JSESSIONID cookies. Copy them from browser DevTools or paste Copy as cURL.`;
    }
    if (code === LINKEDIN_COOKIES_REJECTED) {
      return t`LinkedIn rejected those cookies or they expired. Sign in cleanly and copy fresh cookies.`;
    }
    if (code === LINKEDIN_LOGIN_BLOCKED) {
      return t`LinkedIn blocked the sign-in attempt. Open LinkedIn in an incognito tab, complete any check, close the tab, and paste fresh cookies.`;
    }
    return null;
  };
}

/** Bridges send field prompts in English; translate known ones into the active UI locale. */
function useFieldLabel() {
  const { t } = useLingui();
  return (field: { id: string; label: string }): string => {
    const id = field.id.toLowerCase();
    const label = field.label.trim().toLowerCase();
    if (label === "email or phone number" || id === "identifier") {
      return t`Email or phone number`;
    }
    if (label === "email" || id === "email") {
      return t`Email`;
    }
    if (label === "phone number" || id === "phone" || id === "phone_number") {
      return t`Phone number`;
    }
    if (label === "password" || id === "password") {
      return t`Password`;
    }
    if (label === "code" || id === "code") {
      return t`Code`;
    }
    if (
      label === "verification code" ||
      label === "email verification code" ||
      label === "pin" ||
      label === "2fa code" ||
      id === "pin" ||
      id === "verification_code" ||
      id === "2fa_code"
    ) {
      return t`Verification code`;
    }
    return field.label;
  };
}

const COOKIE_STEP_ID = "fi.mau.linkedin.login.enter_cookies";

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
  const { t } = useLingui();
  const refusalText = useRefusalText();
  const fieldLabel = useFieldLabel();
  const labels = useChannelLabels();
  const [step, setStep] = useState<Qr | InputStep | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [cookieMode, setCookieMode] = useState<"tokens" | "curl">("tokens");
  const [liAt, setLiAt] = useState("");
  const [jsessionId, setJsessionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A refusal the person can act on says what to do; anything else is the plain failure.
  const [refusal, setRefusal] = useState<string | null>(null);
  // The login to give up when the dialog closes before it finished.
  const unfinished = useRef<string | null>(null);
  // What the wait loop calls, read when it is needed, so a new function from the parent never restarts the loop.
  const latest = useRef({ api, onConnected, onOpenChange, refusalText });
  useEffect(() => {
    latest.current = { api, onConnected, onOpenChange, refusalText };
  });

  /** Moves to what the server says comes next. */
  function follow(next: MatrixLoginState) {
    setValues({});
    setLiAt("");
    setJsessionId("");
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
      setRefusal(latest.current.refusalText(error));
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
      setLiAt("");
      setJsessionId("");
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

  const isCookiesStep = step?.status === "input" && step.stepId === COOKIE_STEP_ID;
  const inputReady =
    step?.status === "input" &&
    (isCookiesStep
      ? cookieMode === "tokens"
        ? Boolean(liAt.trim() && jsessionId.trim())
        : Boolean(values.cookies?.trim())
      : step.fields.every((field) => Boolean(values[field.id]?.trim())));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (step?.status !== "input" || !inputReady) return;
    const answered = step;
    const payload = isCookiesStep
      ? cookieMode === "tokens"
        ? { li_at: liAt.trim(), jsessionid: jsessionId.trim() }
        : { cookies: (values.cookies ?? "").trim() }
      : values;
    void run(() => api.submit(channel, answered.loginId, answered.stepId, payload));
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className={isCookiesStep ? "sm:max-w-lg" : undefined}>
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
          isCookiesStep ? (
            <form id="bridge-login" onSubmit={submit} className="flex flex-col gap-3">
              <p className="text-xs leading-relaxed text-muted-foreground">
                <Trans>
                  LinkedIn asked for browser verification because this server runs on a cloud IP
                  (locally it asks only for the email code). With linkedin.com signed in on your
                  browser, open DevTools (F12) → Application → Cookies → https://www.linkedin.com
                  and paste li_at and JSESSIONID, or paste Copy as cURL from the Network tab.
                </Trans>
              </p>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={cookieMode === "tokens" ? "default" : "outline"}
                  onClick={() => setCookieMode("tokens")}
                >
                  {t`li_at + JSESSIONID`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={cookieMode === "curl" ? "default" : "outline"}
                  onClick={() => setCookieMode("curl")}
                >
                  {t`Paste cURL / JSON`}
                </Button>
              </div>
              {cookieMode === "tokens" ? (
                <>
                  <Input
                    aria-label="li_at"
                    placeholder="li_at (AQEDA...)"
                    type="password"
                    autoComplete="off"
                    value={liAt}
                    onChange={(event) => setLiAt(event.target.value)}
                  />
                  <Input
                    aria-label="JSESSIONID"
                    placeholder='JSESSIONID ("ajax:...")'
                    autoComplete="off"
                    value={jsessionId}
                    onChange={(event) => setJsessionId(event.target.value)}
                  />
                </>
              ) : (
                <Textarea
                  aria-label={t`cURL or cookie JSON`}
                  placeholder={t`Paste Copy as cURL, cookie JSON, or Cookie header here`}
                  value={values.cookies ?? ""}
                  onChange={(event) => setValues({ cookies: event.target.value })}
                  className="min-h-28 font-mono text-xs"
                />
              )}
            </form>
          ) : (
            <form id="bridge-login" onSubmit={submit} className="flex flex-col gap-3">
              {step.fields.map((field) => {
                const label = fieldLabel(field);
                return (
                  <Input
                    key={field.id}
                    aria-label={label}
                    placeholder={label}
                    type={field.secret ? "password" : "text"}
                    autoComplete="off"
                    value={values[field.id] ?? ""}
                    onChange={(event) => setValues({ ...values, [field.id]: event.target.value })}
                  />
                );
              })}
            </form>
          )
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
            <Button type="submit" form="bridge-login" disabled={busy || !inputReady}>
              <Trans>Connect</Trans>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
