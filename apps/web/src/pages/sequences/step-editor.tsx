import type {
  LinkedinKind,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  ValidateWhatsappResult,
  VariableData,
  VariableGroup,
} from "@althius/contracts";
import {
  LINKEDIN_KINDS,
  LINKEDIN_NOTE_MAX_LENGTH,
  SEQUENCE_BRANCHES,
  SEQUENCE_CHANNELS,
  SEQUENCE_VARIABLES,
} from "@althius/contracts";
import { Button, cn, Input, NativeSelect, NativeSelectOption, Textarea } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { ChannelMark } from "./channel-mark";
import type { StepDraft } from "./sequence-draft";
import { isPlainConnection } from "./sequence-draft";
import {
  useBranchLabels,
  useChannelLabels,
  useConditionLabels,
  useLinkedinKindLabels,
} from "./sequence-labels";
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
  hasInviteBefore = false,
  senderEmail,
  selectedContactPhone,
  waitReasonText,
  onValidateWhatsapp,
  onRetry,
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
  /** Whether an earlier step in this sequence is a LinkedIn connection request. */
  hasInviteBefore?: boolean | undefined;
  senderEmail?: string | undefined;
  selectedContactPhone?: string | null | undefined;
  waitReasonText?: string | null | undefined;
  onValidateWhatsapp?: ((phone: string) => Promise<ValidateWhatsappResult>) | undefined;
  onRetry?: (() => Promise<void>) | undefined;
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
  const conditions = useConditionLabels();
  const branches = useBranchLabels();
  const writesMessage = !isPlainConnection(step);
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const delayId = useId();
  const [last, setLast] = useState<"subject" | "body">("body");
  const [showVars, setShowVars] = useState(false);
  const [checkingWhatsapp, setCheckingWhatsapp] = useState(false);
  const [whatsappStatus, setWhatsappStatus] = useState<ValidateWhatsappResult | null>(null);
  const [retrying, setRetrying] = useState(false);

  async function checkWhatsapp() {
    if (!onValidateWhatsapp || !selectedContactPhone || checkingWhatsapp) return;
    setCheckingWhatsapp(true);
    setWhatsappStatus(null);
    try {
      setWhatsappStatus(await onValidateWhatsapp(selectedContactPhone));
    } catch {
      setWhatsappStatus({ status: "no_account", identifier: null });
    } finally {
      setCheckingWhatsapp(false);
    }
  }

  async function retry() {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  }
  const groupLabels: Record<VariableGroup, string> = {
    contact: t`Contact`,
    account: t`Account`,
    sender: t`You`,
  };
  const senderName = data.sender?.name?.trim() || "";
  const senderDisplay = senderEmail
    ? senderName
      ? `${senderName} <${senderEmail}>`
      : senderEmail
    : senderName;
  const isLinkedinInvite =
    step.channel === "linkedin" &&
    (step.linkedinKind === "connection" || step.linkedinKind === "connection_note");
  const availableConditions: SequenceCondition[] = [
    ...(hasInviteBefore || step.condition === "connection_accepted"
      ? (["connection_accepted"] as const)
      : []),
    "replied",
    "opened",
  ];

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
        <p className="text-xs text-muted-foreground">{t`Step ${index + 1} of ${total}`}</p>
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

            {editable && index > 0 ? (
              <label
                htmlFor={delayId}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground"
              >
                <span>{t`Business days`}</span>
                <Input
                  id={delayId}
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
              </label>
            ) : null}

            {editable ? (
              <NativeSelect
                aria-label={t`Contact`}
                value={step.contactId ?? ""}
                onChange={(event) => {
                  setWhatsappStatus(null);
                  onChange({ contactId: event.target.value || null });
                }}
              >
                <NativeSelectOption value="">—</NativeSelectOption>
                {contacts.map((contact) => (
                  <NativeSelectOption key={contact.id} value={contact.id}>
                    {contact.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}

            {step.channel === "whatsapp" && selectedContactPhone && onValidateWhatsapp ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={checkingWhatsapp}
                onClick={() => void checkWhatsapp()}
              >
                {checkingWhatsapp ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                {t`Validate WhatsApp`}
              </Button>
            ) : null}

            {editable && step.channel === "linkedin" ? (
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

            {editable && index > 0 ? (
              <>
                <NativeSelect
                  aria-label={t`Condition`}
                  value={step.condition ?? ""}
                  onChange={(event) => {
                    const value = event.target.value as SequenceCondition | "";
                    onChange(
                      value
                        ? { condition: value, branch: step.branch ?? "yes" }
                        : { condition: undefined, branch: undefined },
                    );
                  }}
                >
                  <NativeSelectOption value="">{t`Always`}</NativeSelectOption>
                  {availableConditions.map((cond) => (
                    <NativeSelectOption key={cond} value={cond}>
                      {conditions[cond]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {step.condition ? (
                  <NativeSelect
                    aria-label={t`Tree branch`}
                    value={step.branch ?? "yes"}
                    onChange={(event) => onChange({ branch: event.target.value as SequenceBranch })}
                  >
                    {SEQUENCE_BRANCHES.map((b) => (
                      <NativeSelectOption key={b} value={b}>
                        {branches[b]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : null}
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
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

        {waitReasonText ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
            <span>{waitReasonText}</span>
            {onRetry ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={retrying}
                onClick={() => void retry()}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t`Retry`}
              </Button>
            ) : null}
          </div>
        ) : null}

        {whatsappStatus ? (
          <p className="flex items-center gap-1.5 text-xs">
            {whatsappStatus.status === "valid" ? (
              <>
                <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                <span className="text-success">
                  {t`Valid WhatsApp number`} ({whatsappStatus.identifier})
                </span>
              </>
            ) : whatsappStatus.status === "unavailable" || whatsappStatus.status === "invalid" ? (
              <>
                <ShieldAlert className="size-3.5 text-destructive" aria-hidden="true" />
                <span className="text-destructive">
                  {whatsappStatus.status === "invalid"
                    ? t`Invalid phone number format`
                    : t`This WhatsApp number is not registered on WhatsApp`}
                </span>
              </>
            ) : (
              <>
                <ShieldAlert className="size-3.5 text-warning" aria-hidden="true" />
                <span className="text-warning">{t`Connect WhatsApp first to validate numbers`}</span>
              </>
            )}
          </p>
        ) : null}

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
                <span className="font-medium text-foreground">{t`Include a note`}</span>
                <span
                  className={cn(
                    "text-muted-foreground",
                    step.body.length > LINKEDIN_NOTE_MAX_LENGTH && "text-destructive",
                  )}
                >
                  {`${step.body.length}/${LINKEDIN_NOTE_MAX_LENGTH} `}
                  {t`characters`}
                </span>
              </div>
            ) : null}

            {step.channel === "email" ? (
              <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2.5 text-xs">
                {senderDisplay ? (
                  <>
                    <span className="text-muted-foreground">{t`From`}</span>
                    <span className="truncate font-semibold text-foreground">{senderDisplay}</span>
                  </>
                ) : null}
                <span className={cn("shrink-0 text-muted-foreground", senderDisplay && "ml-2")}>
                  {t`Subject`}
                </span>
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

            {writesMessage ? (
              <button
                type="button"
                aria-expanded={showVars}
                onClick={() => setShowVars((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 self-end rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-2xs hover:text-foreground lg:absolute lg:top-1/2 lg:right-0 lg:-translate-y-1/2 lg:rounded-r-none lg:border-r-0 lg:px-1.5 lg:py-2.5 lg:[writing-mode:vertical-rl]"
              >
                <Code2 aria-hidden="true" className="size-3" />
                <span>{t`Variables`}</span>
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      <StepPreview step={step} data={data} />
    </section>
  );
}
