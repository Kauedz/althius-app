import type { LinkedinKind, SequenceChannel, VariableData } from "@althius/contracts";
import { manualSend, missingVariables, renderSequenceText } from "@althius/contracts";
import { Button, buttonVariants } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";

const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);

/**
 * Sends the next step by hand: a link that opens it in the person's own e-mail app, WhatsApp or LinkedIn with the
 * variables filled in, and a button to record it as sent once it went out. LinkedIn takes no text from a link, so
 * opening it copies the text, and WhatsApp's later blocks are copied one at a time.
 */
export function StepManualSend({
  step,
  contact,
  data,
  onSent,
}: {
  step: {
    channel: SequenceChannel;
    linkedinKind: LinkedinKind;
    subject: string;
    body: string;
  };
  contact: { email: string | null; phone: string | null; linkedinUrl: string | null } | undefined;
  data: VariableData;
  onSent: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const held = [step.subject, step.body].some((text) => missingVariables(text, data).length > 0);
  const send =
    contact && !held
      ? manualSend({
          channel: step.channel,
          linkedinKind: step.linkedinKind,
          subject: step.channel === "email" ? renderSequenceText(step.subject, data) : null,
          body: renderSequenceText(step.body, data),
          contact,
        })
      : null;

  async function markSent() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSent();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const label: Record<SequenceChannel, string> = {
    email: t`Open in your email app`,
    whatsapp: t`Open WhatsApp`,
    linkedin: t`Open LinkedIn`,
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {send ? (
        <a
          href={send.url}
          target={step.channel === "email" ? undefined : "_blank"}
          rel="noopener noreferrer"
          onClick={() => send.copy && copy(send.copy)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {label[step.channel]}
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">
          {held ? t`Fill in the missing variables first` : t`No address for this contact`}
        </p>
      )}
      {send?.copy ? (
        <span className="text-xs text-muted-foreground">{t`Opening copies the message`}</span>
      ) : null}
      {send?.blocks
        ?.map((block, index) => ({ block, number: index + 1 }))
        .filter(({ number }) => number > 1)
        .map(({ block, number }) => (
          <Button key={number} variant="ghost" size="sm" onClick={() => copy(block)}>
            {t`Copy block ${number}`}
          </Button>
        ))}
      <Button size="sm" disabled={busy} onClick={() => void markSent()}>
        {t`Mark as sent`}
      </Button>
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          {t`Couldn't save. Try again.`}
        </p>
      ) : null}
    </div>
  );
}
