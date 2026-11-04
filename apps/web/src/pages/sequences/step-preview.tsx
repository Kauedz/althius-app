import type { VariableData } from "@althius/contracts";
import { segmentSequenceText } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import type { StepDraft } from "./sequence-draft";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
    >
      {initials(name)}
    </span>
  );
}

/** A text with each variable filled and marked, and the ones that have no value marked as missing. */
function Filled({ text, data }: { text: string; data: VariableData }) {
  return (
    <>
      {segmentSequenceText(text, data).map((part, index) =>
        part.kind === "text" ? (
          <span key={`${index}-${part.text}`}>{part.text}</span>
        ) : (
          <mark
            key={`${index}-${part.text}`}
            data-kind={part.kind}
            className={
              part.kind === "value"
                ? "rounded-sm bg-primary/15 px-0.5 text-primary"
                : "rounded-sm bg-destructive/15 px-0.5 text-destructive"
            }
          >
            {part.text}
          </mark>
        ),
      )}
    </>
  );
}

/**
 * How a step arrives, drawn for its channel with the contact, the account and the sender filled in: an e-mail, a
 * WhatsApp chat or a LinkedIn message. Variables with a value are marked, and the ones without are marked as missing.
 */
export function StepPreview({ step, data }: { step: StepDraft; data: VariableData }) {
  const { t } = useLingui();
  const contact = data.contact?.name?.trim() || t`Contact`;
  const sender = data.sender?.name?.trim() || t`You`;
  const message: ReactNode = step.body.trim() ? (
    <Filled text={step.body} data={data} />
  ) : (
    <span data-empty="true" className="text-muted-foreground italic">
      {step.channel === "linkedin" && step.linkedinKind === "connection"
        ? t`Connection request`
        : t`Message`}
    </span>
  );

  return (
    <section
      aria-label={t`How it arrives`}
      className="overflow-hidden rounded-lg border border-border bg-card text-sm"
    >
      {step.channel === "email" ? (
        <div data-channel="email">
          <div className="border-b border-border px-3 py-2 font-medium">
            {step.subject.trim() ? (
              <Filled text={step.subject} data={data} />
            ) : (
              <span data-empty="true" className="text-muted-foreground italic">
                {t`Subject`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
            <Avatar name={sender} />
            <span className="min-w-0">
              <strong className="font-medium text-foreground">{sender}</strong>
              {" → "}
              {contact}
              {data.contact?.email ? ` <${data.contact.email}>` : ""}
            </span>
          </div>
          <div className="px-3 pb-3 whitespace-pre-wrap">{message}</div>
        </div>
      ) : null}
      {step.channel === "whatsapp" ? (
        <div data-channel="whatsapp">
          <div className="flex items-center gap-2 bg-success/15 px-3 py-2">
            <Avatar name={contact} />
            <strong className="font-medium">{contact}</strong>
          </div>
          <div className="flex flex-col bg-muted p-3">
            <div className="max-w-[85%] self-end rounded-lg bg-success/20 px-3 py-2 whitespace-pre-wrap">
              {message}
            </div>
          </div>
        </div>
      ) : null}
      {step.channel === "linkedin" ? (
        <div data-channel="linkedin" className="flex gap-3 p-3">
          <Avatar name={sender} />
          <div className="min-w-0">
            <p className="font-medium">{sender}</p>
            <p className="whitespace-pre-wrap">{message}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
