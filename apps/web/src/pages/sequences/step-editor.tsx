import type {
  LinkedinKind,
  SequenceChannel,
  VariableData,
  VariableGroup,
} from "@althius/contracts";
import {
  LINKEDIN_KINDS,
  LINKEDIN_NOTE_MAX_LENGTH,
  SEQUENCE_CHANNELS,
  SEQUENCE_VARIABLES,
} from "@althius/contracts";
import { Button, cn, Input, NativeSelect, NativeSelectOption, Textarea } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { StepDraft } from "./sequence-draft";
import { isPlainConnection } from "./sequence-draft";
import { useChannelLabels, useLinkedinKindLabels } from "./sequence-labels";
import { StepPreview } from "./step-preview";

const GROUPS: VariableGroup[] = ["contact", "account", "sender"];

/**
 * One step: its channel, who it goes to, how long it waits, its text, and below all that how it arrives. A step that
 * cannot be edited (the sequence was decided) shows only its title and how it arrives.
 */
export function StepEditor({
  step,
  index,
  total,
  editable,
  contacts,
  data,
  onChange,
  onMove,
  onDelete,
}: {
  step: StepDraft;
  index: number;
  total: number;
  editable: boolean;
  contacts: { id: string; name: string }[];
  data: VariableData;
  onChange: (patch: Partial<StepDraft>) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const kinds = useLinkedinKindLabels();
  const writesMessage = !isPlainConnection(step);
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const [last, setLast] = useState<"subject" | "body">("body");
  const groupLabels: Record<VariableGroup, string> = {
    contact: t`Contact`,
    account: t`Account`,
    sender: t`You`,
  };

  /** Puts a variable where the cursor is in the field last used, and keeps the cursor after it. */
  function insert(token: string) {
    const inSubject = last === "subject" && step.channel === "email";
    const field = inSubject ? subject.current : body.current;
    const text = inSubject ? step.subject : step.body;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? start;
    const next = text.slice(0, start) + token + text.slice(end);
    onChange(inSubject ? { subject: next } : { body: next });
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-2">
        {editable ? (
          <Input
            aria-label={t`Title`}
            placeholder={t`Title`}
            value={step.title}
            onChange={(event) => onChange({ title: event.target.value })}
            className="min-w-40 flex-1 text-base font-medium"
          />
        ) : (
          <h3 className="min-w-40 flex-1 text-base font-medium">{step.title}</h3>
        )}
        <span className="text-sm text-muted-foreground">{t`Step ${index + 1} of ${total}`}</span>
        {editable ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Move up`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ChevronUp aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Move down`}
              disabled={index === total - 1}
              onClick={() => onMove(1)}
            >
              <ChevronDown aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Delete step`}
              disabled={total === 1}
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </header>

      {editable ? (
        <>
          <div role="tablist" className="flex gap-1 border-b border-border">
            {SEQUENCE_CHANNELS.map((channel: SequenceChannel) => (
              <button
                key={channel}
                type="button"
                role="tab"
                aria-selected={channel === step.channel}
                onClick={() => onChange({ channel })}
                className={cn(
                  "-mb-px border-b-2 px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  channel === step.channel
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {channels[channel]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label={t`Contact`}
              value={step.contactId ?? ""}
              onChange={(event) => onChange({ contactId: event.target.value || null })}
            >
              <NativeSelectOption value="">—</NativeSelectOption>
              {contacts.map((contact) => (
                <NativeSelectOption key={contact.id} value={contact.id}>
                  {contact.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {step.channel === "linkedin" ? (
              <NativeSelect
                aria-label={t`LinkedIn type`}
                value={step.linkedinKind}
                onChange={(event) => onChange({ linkedinKind: event.target.value as LinkedinKind })}
              >
                {LINKEDIN_KINDS.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {kinds[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
            {index > 0 ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Input
                  aria-label={t`Business days`}
                  type="number"
                  min={0}
                  max={60}
                  value={step.delayDays}
                  onChange={(event) =>
                    onChange({ delayDays: Math.max(0, Number(event.target.value) || 0) })
                  }
                  className="w-20"
                />
                {t`business days after the step before`}
              </div>
            ) : null}
          </div>
          {step.channel === "email" ? (
            <Input
              ref={subject}
              aria-label={t`Subject`}
              placeholder={t`Subject`}
              value={step.subject}
              onFocus={() => setLast("subject")}
              onChange={(event) => onChange({ subject: event.target.value })}
            />
          ) : null}
          {writesMessage ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {GROUPS.map((group) => (
                <div key={group} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-caption tracking-wide text-muted-foreground uppercase">
                    {groupLabels[group]}
                  </span>
                  {SEQUENCE_VARIABLES.filter((variable) => variable.group === group).map(
                    (variable) => (
                      <button
                        key={variable.name}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insert(variable.token)}
                        className="inline-flex h-6 items-center rounded-md border border-border bg-background px-2 font-mono text-caption hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {variable.token}
                      </button>
                    ),
                  )}
                </div>
              ))}
            </div>
          ) : null}
          {writesMessage ? (
            <Textarea
              ref={body}
              aria-label={t`Message`}
              placeholder={t`Message`}
              value={step.body}
              onFocus={() => setLast("body")}
              onChange={(event) => onChange({ body: event.target.value })}
              className="min-h-32"
            />
          ) : null}
          {step.channel === "linkedin" && step.linkedinKind === "connection_note" ? (
            <p
              className={cn(
                "text-right text-xs",
                step.body.length > LINKEDIN_NOTE_MAX_LENGTH
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {step.body.length}/{LINKEDIN_NOTE_MAX_LENGTH}
            </p>
          ) : null}
        </>
      ) : null}
      <StepPreview step={step} data={data} />
    </section>
  );
}
