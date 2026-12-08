import {
  credentialIssue,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  signupRequiresEmailVerification,
} from "@althius/core";
import {
  AlthiusLogo,
  Button,
  Input,
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  Label,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PasskeySignIn } from "../components/PasskeySignIn";
import { authClient } from "../lib/auth";
import type { AuthCapabilities } from "../lib/auth-capabilities";
import { fetchAuthCapabilities } from "../lib/auth-capabilities";
import { clearSpaceSelection } from "../lib/rpc";
import { runSsoFlow } from "../lib/sso-flow";
import { authErrorText, credentialIssueText } from "../lib/user-error";

type AuthMode = "in" | "up" | "forgot";

/** The deployment lets in approved e-mails only, and this one is not approved yet: it waits in line. */
function isWaitlisted(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EMAIL_NOT_ALLOWED"
  );
}

const fieldClass = "mt-2 h-12 rounded-none px-4 text-base md:text-base";
const CODE_LENGTH = 6;
export const submitClass = "mt-3 h-12 w-full rounded-none text-base";

export function AuthPage({ mode }: { mode: AuthMode }) {
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();
  const next = searchParams.get("next") ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(() => {
    const code = searchParams.get("error");
    if (!code || code === "EMAIL_NOT_ALLOWED") return null;
    return authErrorText({ code }, t`Could not continue`);
  });
  const [waitlisted, setWaitlisted] = useState(
    () => searchParams.get("error") === "EMAIL_NOT_ALLOWED",
  );
  const [pending, setPending] = useState(false);
  const entering = useRef(false);
  const [resetSent, setResetSent] = useState(false);
  // Signup triggers a session refresh that remounts the anonymous auth page.
  const sent = resetSent || searchParams.get("verify") === "email";
  const [reset, setReset] = useState<AuthCapabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState(false);
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const useCode = Boolean(reset?.passwordAuth && reset.emailCode) && mode !== "forgot";
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeMode = useCode && !password;
  const codeStep = useCode && codeSent;
  const passwordFieldId = mode === "in" ? "current-password" : "new-password";
  const title =
    sent || codeStep ? (
      <Trans>Check your email</Trans>
    ) : mode === "in" ? (
      <Trans>Sign in to Althius</Trans>
    ) : mode === "up" ? (
      <Trans>Create your Althius</Trans>
    ) : (
      <Trans>Reset your password</Trans>
    );

  useEffect(() => {
    setReset(null);
    setCapabilityError(false);
    let active = true;
    void fetchAuthCapabilities()
      .then((capabilities) => {
        if (active) setReset(capabilities);
      })
      .catch(() => {
        if (active) setCapabilityError(true);
      });
    return () => {
      // Do not abort on unmount: a guard redirect that bounces through this
      // page only mounts it for a render or two, and the cancelled fetch then
      // surfaces as a failed request. `active` drops the result; the request
      // keeps its own time bound.
      active = false;
    };
  }, [mode, capabilityAttempt]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reset?.passwordAuth) return;
    if (codeStep) {
      // An unfinished code would spend one of the code's three attempts.
      if (code.length === CODE_LENGTH) await verifyCode(code);
      return;
    }
    if (!email.trim()) {
      setError(t`Enter your email`);
      return;
    }
    if (!password && mode !== "forgot" && !codeMode) {
      setError(t`Enter your password`);
      return;
    }
    const issue = credentialIssue({
      email,
      password: mode === "forgot" || codeMode ? undefined : password,
    });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    if (codeMode) {
      await requestCode();
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (mode === "forgot") {
        const resetUrl = reset?.resetUrl ?? new URL("/reset-password", window.location.origin).href;
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: resetUrl,
        });
        if (result.error) {
          setError(authErrorText(result.error, t`Could not send reset email`));
          return;
        }
        setResetSent(true);
        return;
      }
      const trimmedEmail = email.trim();
      const callbackURL = next.startsWith("/invite/")
        ? new URL(`/sign-in?next=${encodeURIComponent(next)}`, window.location.origin).href
        : undefined;
      const result =
        mode === "up"
          ? await authClient.signUp.email({
              email: trimmedEmail,
              password,
              name: name || trimmedEmail.split("@")[0] || "User",
              callbackURL,
            })
          : await authClient.signIn.email({ email: trimmedEmail, password });
      if (result.error) {
        if (isWaitlisted(result.error)) setWaitlisted(true);
        else setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      if (mode === "up" && signupRequiresEmailVerification(result.data)) {
        setSearchParams({ verify: "email" });
        return;
      }
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  /** Emails the person a sign-in code for the address typed, so no password is needed. */
  async function requestCode() {
    if (pending) return;
    if (!email.trim()) {
      setError(t`Enter your email`);
      return;
    }
    const issue = credentialIssue({ email, password: undefined });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const request = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: "sign-in",
      });
      if (request.error) {
        if (isWaitlisted(request.error)) setWaitlisted(true);
        else setError(authErrorText(request.error, t`Could not continue`));
        return;
      }
      setCode("");
      setCodeSent(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  async function verifyCode(otp: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const trimmedEmail = email.trim();
      const result = await authClient.signIn.emailOtp({
        email: trimmedEmail,
        otp,
        // Only used when this creates the account.
        name: mode === "up" ? name || trimmedEmail.split("@")[0] || "User" : undefined,
      });
      if (result.error) {
        if (isWaitlisted(result.error)) setWaitlisted(true);
        else setError(authErrorText(result.error, t`Could not continue`));
        setCode("");
        return;
      }
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function enterApp() {
    clearSpaceSelection();
    // The routes move a signed-in user on once the session refetch lands. Navigating
    // first beats it, so the guards bounce through sign-in and the shell.
    entering.current = true;
    setPending(true);
  }

  function leaveCodeStep() {
    setCodeSent(false);
    setCode("");
    setError(null);
  }

  async function signInWithSso() {
    setError(null);
    try {
      const isNextAllowed = next === "/integrations/setup" || next.startsWith("/invite/");
      const ssoDestination = isNextAllowed ? next : "/app";
      const ssoNewUserDestination = next.startsWith("/invite/") ? next : "/onboarding";
      const result = await runSsoFlow(
        (disableRedirect, callbackURL) =>
          authClient.signIn.social({
            disableRedirect,
            provider: "oidc",
            newUserCallbackURL: callbackURL(ssoNewUserDestination),
            callbackURL: callbackURL(ssoDestination),
            errorCallbackURL: callbackURL("/sign-in"),
          }),
        [
          "/app",
          "/onboarding",
          "/integrations/setup",
          "/sign-in",
          ...(next.startsWith("/invite/") ? [next] : []),
        ],
      );
      if (isWaitlisted(result.error)) setWaitlisted(true);
      else if (result.error) setError(authErrorText(result.error, t`Could not continue`));
    } catch {
      setError(t`Could not continue`);
    }
  }

  if (!sent && !reset && !capabilityError) {
    return <div className="h-full bg-background" />;
  }

  if (waitlisted) {
    return (
      <AuthSplitFrame
        onSubmit={(event) => event.preventDefault()}
        title={<Trans>You’re on the waiting list</Trans>}
      >
        <p className="mb-8 max-w-sm text-center text-muted-foreground">
          <Trans>Access is by approval only. Your email is on the list.</Trans>
        </p>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className={submitClass}
          onClick={() => {
            setWaitlisted(false);
            setCode("");
            setCodeSent(false);
            setPassword("");
          }}
        >
          <Trans>Back</Trans>
        </Button>
      </AuthSplitFrame>
    );
  }

  return (
    <AuthSplitFrame
      onSubmit={submit}
      title={title}
      note={mode === "in" && !sent && !codeStep ? <Trans>Good to see you again.</Trans> : null}
    >
      {sent ? (
        <div className="w-full space-y-4 text-center">
          {resetSent ? (
            <p className="text-sm text-muted-foreground">
              <Trans>If an account exists for this email, we sent a reset link.</Trans>
            </p>
          ) : null}
          <Link to="/sign-in" className="inline-block font-medium text-foreground">
            <Trans>Back to sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          {capabilityError ? (
            <div role="alert" className="w-full text-center">
              <p>
                <Trans>Could not load sign-in options</Trans>
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCapabilityAttempt((attempt) => attempt + 1)}
              >
                <Trans>Retry</Trans>
              </Button>
            </div>
          ) : null}
          {reset?.sso && !reset.passwordAuth && mode !== "forgot" ? (
            <Button
              type="button"
              disabled={pending}
              className={submitClass}
              onClick={() => void signInWithSso()}
            >
              <Trans>Continue with {reset.sso.name}</Trans>
            </Button>
          ) : null}
          {error && !reset?.passwordAuth ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {reset?.passwordAuth ? (
            <>
              {mode === "up" && !codeStep ? (
                <div className="mb-4 w-full">
                  <Label htmlFor="name" className="text-muted-foreground">
                    <Trans>Name</Trans>
                  </Label>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t`Your name`}
                    className={fieldClass}
                  />
                </div>
              ) : null}
              {codeStep ? (
                <div className="flex w-full justify-center">
                  <InputOTP
                    aria-label={t({ message: "Code", context: "email sign-in" })}
                    maxLength={CODE_LENGTH}
                    pattern={"^\\d+$"}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    value={code}
                    onChange={setCode}
                    onComplete={(value: string) => void verifyCode(value)}
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((index) => (
                        <InputOTPSlot
                          key={index}
                          index={index}
                          className="size-12 text-lg first:rounded-l-none last:rounded-r-none"
                        />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
              ) : (
                <div className="w-full">
                  <Label htmlFor="email" className="text-muted-foreground">
                    <Trans>Email</Trans>
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    autoComplete={mode === "in" ? "username webauthn" : "username"}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t`Your email address`}
                    type="email"
                    required
                    className={fieldClass}
                  />
                </div>
              )}
              {mode !== "forgot" && !codeStep ? (
                <div className="mt-4 w-full">
                  <Label htmlFor={passwordFieldId} className="text-muted-foreground">
                    <Trans>Password</Trans>
                  </Label>
                  <Input
                    id={passwordFieldId}
                    name="password"
                    autoComplete={mode === "in" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t`Password`}
                    type="password"
                    required={!useCode}
                    minLength={mode === "up" ? MIN_PASSWORD_LENGTH : undefined}
                    maxLength={MAX_PASSWORD_LENGTH}
                    className={fieldClass}
                  />
                  {mode === "in" && reset?.passwordAuth ? (
                    <div className="mt-2 text-right text-sm">
                      <Link to="/forgot-password" className="font-medium text-foreground">
                        <Trans>Forgot password?</Trans>
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="mt-3 w-full text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                disabled={pending || (codeStep && code.length < CODE_LENGTH)}
                className={submitClass}
              >
                {pending ? (
                  <Trans>Working…</Trans>
                ) : codeMode ? (
                  <Trans>Continue</Trans>
                ) : mode === "in" ? (
                  <Trans>Sign in</Trans>
                ) : mode === "forgot" ? (
                  <Trans>Send reset link</Trans>
                ) : (
                  <Trans>Create account</Trans>
                )}
              </Button>
              {mode === "in" && !codeStep ? (
                <PasskeySignIn
                  disabled={pending}
                  className={submitClass}
                  onSignedIn={enterApp}
                  onError={setError}
                />
              ) : null}
              {mode === "in" && useCode && !codeStep ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={pending}
                  className={submitClass}
                  onClick={() => void requestCode()}
                >
                  <Trans>Sign in with a code</Trans>
                </Button>
              ) : null}
              {codeStep ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={pending}
                  className="mt-3 text-muted-foreground"
                  onClick={leaveCodeStep}
                >
                  <Trans>Back</Trans>
                </Button>
              ) : null}
              {reset.sso && mode !== "forgot" && !codeStep ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={pending}
                  className="mt-3 text-muted-foreground"
                  onClick={() => void signInWithSso()}
                >
                  <Trans>Continue with {reset.sso.name}</Trans>
                </Button>
              ) : null}
              {codeStep ? null : (
                <p className="mt-8 text-muted-foreground">
                  {mode === "in" ? (
                    // Accounts come from an invitation: only an invitation link offers to create one.
                    next.startsWith("/invite/") ? (
                      <>
                        <Trans>First time here?</Trans>{" "}
                        <Link
                          to={`/sign-up?next=${encodeURIComponent(next)}`}
                          className="font-medium text-foreground"
                        >
                          <Trans>Create your password</Trans>
                        </Link>
                      </>
                    ) : null
                  ) : mode === "up" ? (
                    <>
                      <Trans>Already have an account?</Trans>{" "}
                      <Link
                        to={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}
                        className="font-medium text-foreground"
                      >
                        <Trans>Sign in</Trans>
                      </Link>
                    </>
                  ) : (
                    <Link
                      to={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}
                      className="font-medium text-foreground"
                    >
                      <Trans>Back to sign in</Trans>
                    </Link>
                  )}
                </p>
              )}
            </>
          ) : null}
        </>
      )}
    </AuthSplitFrame>
  );
}

export function PasswordResetPage() {
  const { t } = useLingui();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") || !params.get("token") ? t`This reset link is invalid or expired` : null,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const token = params.get("token");
    if (!token) return;
    if (password !== confirmation) {
      setError(t`Passwords do not match`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not reset password`));
        return;
      }
      setComplete(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthSplitFrame onSubmit={submit} title={<Trans>Choose a new password</Trans>}>
      {complete ? (
        <div role="status" className="w-full text-center">
          <p className="text-lg">
            <Trans>Password updated</Trans>
          </p>
          <Link to="/sign-in" className="mt-6 inline-block font-medium">
            <Trans>Sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          <PasswordField
            id="new-password"
            label={t`New password`}
            value={password}
            onChange={setPassword}
          />
          <PasswordField
            id="confirm-password"
            label={t`Confirm password`}
            value={confirmation}
            onChange={setConfirmation}
            className="mt-4"
          />
          {error ? (
            <p role="alert" className="mt-3 w-full text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            disabled={pending || !params.get("token")}
            className={submitClass}
          >
            {pending ? <Trans>Working…</Trans> : <Trans>Reset password</Trans>}
          </Button>
          <Link to="/sign-in" className="mt-6 font-medium">
            <Trans>Back to sign in</Trans>
          </Link>
        </>
      )}
    </AuthSplitFrame>
  );
}

/** The sign-in pages: the form on the left and, on wide screens, what the product does on the right. */
function AuthSplitFrame({
  title,
  note,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  note?: React.ReactNode;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-full bg-background text-foreground lg:grid-cols-2">
      <div className="flex flex-col bg-muted px-6 py-8 lg:px-16">
        <AlthiusLogo className="h-8 self-start" />
        <form
          noValidate
          onSubmit={onSubmit}
          className="mx-auto flex w-full max-w-[480px] flex-1 flex-col items-start justify-center py-12"
        >
          {note ? <p className="font-hand text-lg text-muted-foreground">{note}</p> : null}
          <h1 aria-live="polite" className="mb-8 text-balance text-4xl tracking-tight">
            {title}
          </h1>
          {children}
        </form>
      </div>
      <aside className="hidden flex-col justify-center gap-6 px-16 lg:flex">
        <p className="label-brand">Revenue OS</p>
        {/* Brand phrase (Manual v2.0, cap. 03): always identical, never translated. */}
        <p className="max-w-xl font-heading text-[40px] leading-[1.0] font-extralight text-balance text-foreground xl:text-[56px]">
          TODA VENDA COMEÇA ANTES.
        </p>
        <p className="font-heading text-[13px] uppercase tracking-[0.18em] text-muted-foreground">
          SINAIS DE COMPRA, NÃO LISTAS.
        </p>
        <p className="max-w-xl text-muted-foreground">
          <Trans>
            ICP, personas, target accounts, signals and sequences in one workspace, with you
            approving what matters.
          </Trans>
        </p>
      </aside>
    </div>
  );
}

export function AuthFrame({
  title,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full items-center justify-center bg-background px-6 py-16 text-foreground">
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex w-full max-w-[460px] flex-col items-center"
      >
        <AlthiusLogo className="h-10" />
        <h1
          aria-live="polite"
          className="mb-9 mt-9 text-balance text-center text-4xl tracking-tight"
        >
          {title}
        </h1>
        {children}
      </form>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`w-full ${className}`}>
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        name={id}
        autoComplete="new-password"
        type="password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClass}
      />
    </div>
  );
}
