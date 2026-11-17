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
import { ChevronDown, ChevronUp, Cloud, Code2, Gift, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ChannelMark } from "./channel-mark";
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
  dayNumber = 2,
  senderEmail,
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
  dayNumber?: number | undefined;
  senderEmail?: string | undefined;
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
  const [offer, setOffer] = useState("");
  const [showVars, setShowVars] = useState(false);
  const groupLabels: Record<VariableGroup, string> = {
    contact: t`Contact`,
    account: t`Account`,
    sender: t`You`,
  };
  const senderName = data.sender?.name || "Kaue Zanato";
  const senderDisplay = senderEmail ? `${senderName} <${senderEmail}>` : senderName;
  const isLinkedinInvite =
    step.channel === "linkedin" &&
    (step.linkedinKind === "connection" || step.linkedinKind === "connection_note");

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
      {editable ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-2xs">
              <Plus aria-hidden="true" className="size-3.5" />
              <span>Versão por cargo</span>
            </span>
            <span className="text-xs text-muted-foreground">{t`Step ${index + 1} of ${total}`}</span>
          </div>

          <div className="flex flex-col gap-2.5 rounded-2xl border border-dashed border-border bg-card/40 p-4">
            <div className="flex items-start gap-2.5">
              <Gift aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="flex flex-col gap-0.5">
                <p className="text-xs font-semibold text-foreground">
                  O que a campanha oferece
                </p>
                <p className="text-xs text-muted-foreground">
                  Algo concreto que você entrega antes de pedir o tempo da pessoa. As mensagens oferecem isso. Escreva como complemento de &apos;te mando...&apos;.
                </p>
              </div>
            </div>
            <textarea
              rows={2}
              value={offer}
              onChange={(event) => setOffer(event.target.value)}
              placeholder="Ex.: um diagnóstico dos três gargalos do funil"
              className="w-full resize-none rounded-xl border border-transparent bg-muted/60 px-3.5 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-border focus-visible:bg-background focus-visible:outline-none"
            />
            <div>
              <span className="inline-flex cursor-pointer items-center rounded-full border border-border bg-background px-3.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                Salvar
              </span>
            </div>
          </div>
        </>
      ) : null}

      <div className="relative flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl border border-sky-500/60 bg-background px-3 py-1 ring-2 ring-sky-500/15">
              <ChannelMark channel={step.channel} size={16} />
              {editable ? (
                <div role="tablist" className="flex items-center gap-1">
                  {SEQUENCE_CHANNELS.map((channel: SequenceChannel) => (
                    <button
                      key={channel}
                      type="button"
                      role="tab"
                      aria-selected={channel === step.channel}
                      onClick={() => onChange({ channel })}
                      className={cn(
                        "rounded-md px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        channel === step.channel
                          ? "bg-sky-500/15 text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {channels[channel]}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-xs font-medium">{channels[step.channel]}</span>
              )}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground">
              <span>{`Dia ${dayNumber}`}</span>
              {editable && index > 0 ? (
                <Input
                  aria-label={t`Business days`}
                  type="number"
                  min={0}
                  max={60}
                  value={step.delayDays}
                  onChange={(event) =>
                    onChange({ delayDays: Math.max(0, Number(event.target.value) || 0) })
                  }
                  className="h-5 w-12 border-border/60 px-1.5 py-0 text-xs"
                />
              ) : (
                <ChevronDown aria-hidden="true" className="size-3 text-muted-foreground" />
              )}
            </div>

            {editable ? (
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
            ) : null}

            {editable && step.channel === "linkedin" ? (
              <NativeSelect
                aria-label={t`LinkedIn type`}
                value={step.linkedinKind}
                onChange={(event) =>
                  onChange({ linkedinKind: event.target.value as LinkedinKind })
                }
              >
                {LINKEDIN_KINDS.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {kinds[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {editable && step.channel === "email" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground">
                <Cloud aria-hidden="true" className="size-3.5" />
                <span>Testar outra versão</span>
              </span>
            ) : null}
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
          </div>
        </header>

        <div className="flex items-center gap-2">
          {editable ? (
            <Input
              aria-label={t`Title`}
              placeholder={t`Title`}
              value={step.title}
              onChange={(event) => onChange({ title: event.target.value })}
              className="h-8 min-w-40 flex-1 border-border/60 text-sm font-medium"
            />
          ) : (
            <h3 className="min-w-40 flex-1 text-base font-medium">{step.title}</h3>
          )}
        </div>

        {editable ? (
          <>
            {isLinkedinInvite ? (
              <div className="flex items-center gap-3 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs">
                <button
                  type="button"
                  role="switch"
                  aria-checked={step.linkedinKind === "connection_note"}
                  onClick={() =>
                    onChange({
                      linkedinKind:
                        step.linkedinKind === "connection" ? "connection_note" : "connection",
                    })
                  }
                  className={cn(
                    "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors",
                    step.linkedinKind === "connection_note" ? "bg-foreground" : "bg-border",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block size-3.5 transform rounded-full bg-background transition-transform",
                      step.linkedinKind === "connection_note" ? "translate-x-4" : "translate-x-1",
                    )}
                  />
                </button>
                <span className="font-medium text-foreground">Mandar nota</span>
                <span
                  className={cn(
                    "text-muted-foreground",
                    step.body.length > LINKEDIN_NOTE_MAX_LENGTH && "text-destructive",
                  )}
                >
                  {`${step.body.length} de ${LINKEDIN_NOTE_MAX_LENGTH} caracteres`}
                  <span className="sr-only">{`${step.body.length}/${LINKEDIN_NOTE_MAX_LENGTH}`}</span>
                </span>
              </div>
            ) : null}

            {step.channel === "email" ? (
              <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2.5 text-xs">
                <span className="text-muted-foreground">De</span>
                <span className="truncate font-semibold text-foreground">{senderDisplay}</span>
                <ChevronDown aria-hidden="true" className="size-3 text-muted-foreground" />
                <span className="ml-2 shrink-0 text-muted-foreground">Assunto</span>
                <Input
                  ref={subject}
                  aria-label={t`Subject`}
                  placeholder={t`Subject`}
                  value={step.subject}
                  onFocus={() => setLast("subject")}
                  onChange={(event) => onChange({ subject: event.target.value })}
                  className="h-7 min-w-28 flex-1 border-transparent bg-transparent px-1.5 text-xs font-semibold shadow-none focus-visible:border-border focus-visible:bg-background"
                />
              </div>
            ) : null}

            {writesMessage ? (
              <div
                className={cn(
                  "flex flex-wrap items-center gap-x-3 gap-y-1.5",
                  !showVars && "sr-only",
                )}
              >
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
                          className="inline-flex h-6 items-center rounded-md border border-border bg-background px-2 font-mono text-caption hover:border-sky-500 hover:text-sky-600 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                className="min-h-40 border-border/50 text-sm leading-relaxed"
              />
            ) : null}

            <button
              type="button"
              onClick={() => setShowVars((v) => !v)}
              className="hidden cursor-pointer items-center gap-1 rounded-l-lg border border-r-0 border-border bg-card px-1.5 py-2.5 text-[11px] font-medium text-muted-foreground shadow-2xs hover:text-foreground lg:absolute lg:top-1/2 lg:right-0 lg:flex lg:-translate-y-1/2 lg:[writing-mode:vertical-rl]"
            >
              <Code2 aria-hidden="true" className="size-3" />
              <span>Variáveis</span>
            </button>
          </>
        ) : null}
      </div>

      <StepPreview step={step} data={data} />
    </section>
  );
}
