// W3a: assistente para vincular um número do WhatsApp (QR ou código de pareamento).
// Copiado do OpenBot: packages/ui/src/features/settings/WhatsAppIntegrationPanel.tsx (WhatsAppLinkDialog,
// LinkChoice, ChoiceCard, LinkSteps, LinkWaiting, groupedCode) -> apps/web/src/pages/connectors/whatsapp-link-dialog.tsx
// (Solid -> React; sem o passo do orquestrador, porque no Althius o número fala com os bots do espaço).
import type { ConnectorLinkState, ConnectorMode } from "@althius/contracts";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Spinner,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { QRCodeSVG } from "qrcode.react";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useSpaceRpc } from "../../lib/space-rpc";

type Method = "qr" | "code";
type Live = Extract<ConnectorLinkState, { status: "qr" | "code" }>;

/** Copiado do OpenBot: parseWhatsAppPhoneNumber — só dígitos, com o código do país. */
export function whatsappDigits(value: string): string | null {
  const digits = value.replace(/[^\d]/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** Copiado do OpenBot: groupedCode. */
function groupedCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function WhatsAppLinkDialog({
  open,
  onOpenChange,
  onLinked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLinked: () => void;
}) {
  const { t } = useLingui();
  const fieldId = useId();
  const rpc = useSpaceRpc();
  const [mode, setMode] = useState<ConnectorMode>("personal");
  const [method, setMethod] = useState<Method>("qr");
  const [phone, setPhone] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [linked, setLinked] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  // The link to give up when the dialog closes before the phone finished.
  const unfinished = useRef<{ linkId: string; loginId?: string } | null>(null);
  const latest = useRef({ onLinked });
  useEffect(() => {
    latest.current = { onLinked };
  });

  useEffect(() => {
    if (!open) return;
    setMode("personal");
    setMethod("qr");
    setPhone("");
    setInvalid(false);
    setLive(null);
    setLinked(undefined);
    setFailed(false);
  }, [open]);

  function follow(next: ConnectorLinkState): boolean {
    if (next.status === "qr" || next.status === "code") {
      unfinished.current = { linkId: next.linkId, loginId: next.loginId };
      setLive(next);
      return true;
    }
    if (next.status === "linked") {
      unfinished.current = null;
      setLive(null);
      setLinked(next.address);
      latest.current.onLinked();
      return false;
    }
    if (next.status === "failed") {
      setLive(null);
      setFailed(true);
      return false;
    }
    if (next.status === "waiting") {
      unfinished.current = { linkId: next.linkId, loginId: unfinished.current?.loginId };
      return true;
    }
    return true;
  }

  // Waits for the phone: the QR code changes every ~20 s; a code stays until it is typed.
  useEffect(() => {
    if (!live) return;
    let running = true;
    let current = live;
    (async () => {
      while (running) {
        const next = await rpc.connectorStore.linkWait({
          linkId: current.linkId,
          loginId: current.loginId,
          stepId: current.stepId,
        });
        if (!running) return;
        if (next.status === "waiting") continue;
        if (next.status === "qr" || next.status === "code") {
          const shown = (step: Live) =>
            `${step.status}:${step.loginId}:${step.stepId}:${step.status === "qr" ? step.qr : step.code}`;
          if (shown(next) !== shown(current)) {
            current = next;
            setLive(next);
            return;
          }
          continue;
        }
        follow(next);
        return;
      }
    })().catch(() => {
      if (!running) return;
      setLive(null);
      setFailed(true);
    });
    return () => {
      running = false;
    };
    // A new code (or a refreshed QR) restarts the wait with its own step.
  }, [live, rpc]);

  function close(next: boolean) {
    if (!next) {
      const pending = unfinished.current;
      if (pending) {
        void rpc.connectorStore
          .linkCancel({ linkId: pending.linkId, loginId: pending.loginId })
          .catch(() => undefined);
      }
      unfinished.current = null;
      setLive(null);
    }
    onOpenChange(next);
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const digits = method === "code" ? whatsappDigits(phone) : null;
    if (method === "code" && !digits) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const next = await rpc.connectorStore.linkStart({
        provider: "whatsapp",
        acceptedRisk: true,
        mode,
        method,
        phoneNumber: digits,
      });
      unfinished.current = { linkId: next.linkId };
      follow(next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t`Code copied`);
    } catch {
      toast.error(t`Couldn't copy the code`);
    }
  }

  const choosing = !live && linked === undefined && !failed;
  const title =
    linked !== undefined
      ? linked
        ? t`WhatsApp is linked to ${linked}`
        : t`WhatsApp is linked`
      : t`Link WhatsApp`;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md" data-testid="whatsapp-link-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {choosing ? (
            <DialogDescription>
              <Trans>Choose the number, then link it with WhatsApp on your phone.</Trans>
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {choosing ? (
          <form id="whatsapp-link" onSubmit={start} className="flex flex-col gap-4">
            <ChoiceGroup
              label={t`Number`}
              value={mode}
              onChange={(value) => setMode(value as ConnectorMode)}
              options={[
                {
                  value: "personal",
                  label: t`My personal number`,
                  description: t`Only your "Message yourself" chat and the people you allow can write. Others get no reply.`,
                },
                {
                  value: "bot_only",
                  label: t`A number just for the bots`,
                  description: t`Unknown people get a code to pass to you, and you approve them here.`,
                },
              ]}
            />
            <ChoiceGroup
              label={t`How to link`}
              row
              value={method}
              onChange={(value) => setMethod(value as Method)}
              options={[
                { value: "qr", label: t`QR code` },
                { value: "code", label: t`Pairing code` },
              ]}
            />
            {method === "code" ? (
              <div className="flex flex-col gap-1.5 text-[13px]">
                <Label htmlFor={`${fieldId}-1`} className="text-[13px] text-foreground">
                  <Trans>Phone number</Trans>
                </Label>
                <Input
                  id={`${fieldId}-1`}
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="+55 11 91234-5678"
                  value={phone}
                  aria-invalid={invalid || undefined}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    setInvalid(false);
                  }}
                />
                <span className={cn("text-muted-foreground", invalid && "text-destructive")}>
                  {invalid
                    ? t`Type the phone number with the country code.`
                    : t`With the country code, like +55 11 91234-5678.`}
                </span>
              </div>
            ) : null}
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              <Trans>
                This connection is unofficial. The network may limit or block accounts that send
                automatic messages or many at once. You use it at your own risk, and Althius is not
                responsible for blocks.
              </Trans>
            </p>
          </form>
        ) : null}

        {live?.status === "qr" ? (
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-lg bg-white p-3">
              <QRCodeSVG
                value={live.qr}
                size={196}
                role="img"
                aria-label={t`QR code to link WhatsApp`}
              />
            </div>
            <LinkSteps
              steps={[
                t`Open WhatsApp on your phone`,
                t`Tap Settings, then Linked devices, then Link a device`,
                t`Point your phone at this code`,
              ]}
            />
            <LinkWaiting>
              <Trans>Waiting for the phone. The code changes about every 20 seconds.</Trans>
            </LinkWaiting>
          </div>
        ) : null}

        {live?.status === "code" ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-center gap-3">
              <output
                className="font-mono text-[28px] font-medium tracking-[0.2em]"
                aria-label={t`Pairing code ${live.code.split("").join(" ")}`}
                data-testid="whatsapp-pairing-code"
              >
                {groupedCode(live.code)}
              </output>
              <Button size="sm" variant="outline" onClick={() => void copy(live.code)}>
                <Trans>Copy code</Trans>
              </Button>
            </div>
            <LinkSteps
              steps={[
                t`In WhatsApp, open Linked devices and tap Link a device`,
                t`Tap Link with phone number instead`,
                t`Type this code on your phone`,
              ]}
            />
            <LinkWaiting>
              <Trans>Waiting for the phone.</Trans>
            </LinkWaiting>
          </div>
        ) : null}

        {busy && !live ? (
          <LinkWaiting>
            <Trans>Asking WhatsApp for a code…</Trans>
          </LinkWaiting>
        ) : null}

        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>WhatsApp wasn't linked. Wait a few minutes and try again.</Trans>
          </p>
        ) : null}

        {linked !== undefined ? (
          <p className="text-[14px] leading-relaxed">
            <Trans>
              On your personal number, write in your "Message yourself" chat. The people you allow
              write to the number.
            </Trans>
          </p>
        ) : null}

        <DialogFooter>
          {linked !== undefined ? (
            <Button onClick={() => close(false)}>
              <Trans>Done</Trans>
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                <Trans>Cancel</Trans>
              </Button>
              {failed ? (
                <Button onClick={() => setFailed(false)}>
                  <Trans>Try again</Trans>
                </Button>
              ) : null}
              {choosing ? (
                <Button type="submit" form="whatsapp-link" disabled={busy}>
                  {method === "qr" ? t`Show QR code` : t`Get code`}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Copiado do OpenBot: ChoiceCard (RadioGroup com cartões). */
function ChoiceGroup({
  label,
  value,
  onChange,
  options,
  row = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; description?: string }[];
  row?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-2", row ? "grid-cols-2" : "grid-cols-1")}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a card-sized radio, as in the OpenBot ChoiceCard.
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              checked
                ? "border-primary bg-primary/[0.04]"
                : "border-border hover:bg-foreground/[0.03]",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                checked ? "border-primary bg-primary" : "border-input",
              )}
            >
              {checked ? <span className="size-1.5 rounded-full bg-primary-foreground" /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] font-medium leading-5">{option.label}</span>
              {option.description ? (
                <span className="block text-[13px] leading-5 text-muted-foreground">
                  {option.description}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Copiado do OpenBot: LinkSteps. */
function LinkSteps({ steps }: { steps: string[] }) {
  return (
    <ol className="flex w-full flex-col gap-2 text-[13px] leading-5">
      {steps.map((step, index) => (
        <li key={step} className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-medium"
          >
            {index + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}

/** Copiado do OpenBot: LinkWaiting. */
function LinkWaiting({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-muted-foreground" aria-live="polite">
      <Spinner className="size-3.5" />
      {children}
    </div>
  );
}
