import type { Contact, Sequence, SequenceStep, VariableData } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import type { SequenceAction } from "../../lib/sequences/use-sequences";
import { AccountCadenceWorkflowLink } from "../accounts/account-cadence-workflow-link";
import { ChannelMark } from "./channel-mark";
import { SequenceActions } from "./sequence-actions";
import { draftsOf } from "./sequence-draft";
import { useChannelLabels, useSequenceNote, useStatusLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";
import { StepPreview } from "./step-preview";

type StepState = "sent" | "next" | "waiting" | "skipped";

const stateOf = (step: SequenceStep, nextOrder: number | undefined): StepState =>
  step.status === "sent"
    ? "sent"
    : step.status === "skipped"
      ? "skipped"
      : step.order === nextOrder
        ? "next"
        : "waiting";

/** One step of the timeline: its channel's mark on the line, what it is and when, and the message as it arrives. */
function Step({
  step,
  draft,
  state,
  last,
  data,
  timezone,
  defaultOpen,
}: {
  step: SequenceStep;
  draft: ReturnType<typeof draftsOf>[number];
  state: StepState;
  last: boolean;
  data: VariableData;
  timezone: string;
  defaultOpen: boolean;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const when = useWhen(timezone);
  const waitText = useWaitReason();
  const [open, setOpen] = useState(defaultOpen);
  const previewId = useId();
  const reason = step.status === "pending" ? waitText(step) : null;
  const timing =
    state === "sent" && step.sentAt
      ? { text: t`Sent ${when(step.sentAt)}`, tone: "text-success" }
      : step.scheduledAt && state !== "skipped"
        ? { text: when(step.scheduledAt), tone: "text-muted-foreground" }
        : null;

  return (
    <li
      className="relative flex gap-3.5 pb-6 last:pb-0"
      data-state={state}
      data-testid="sequence-step"
    >
      {last ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-11 bottom-0 left-[17px] w-px",
            state === "sent" ? "bg-success/50" : "bg-border",
          )}
        />
      )}
      <span
        aria-hidden="true"
        className={cn(
          "relative z-1 grid size-9 shrink-0 place-items-center rounded-full border bg-background",
          state === "next" && "border-primary",
          state === "sent" && "border-success/60",
          state === "waiting" && "border-border",
          state === "skipped" && "border-border opacity-50",
        )}
      >
        <ChannelMark channel={step.channel} size={20} />
        {state === "sent" ? (
          <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-success text-background">
            <Check size={10} strokeWidth={3} />
          </span>
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              {step.order} · {channels[step.channel]}
              {step.delayDays > 0 ? ` · ${t`D+${step.delayDays}`}` : ""}
            </p>
            <p className={cn("text-sm font-medium", state === "skipped" && "line-through")}>
              {step.title}
            </p>
          </div>
          <div className="flex flex-col items-end text-xs">
            {state === "next" ? (
              <span className="rounded-full bg-primary px-2 py-0.5 text-primary-foreground">
                <Trans>Next</Trans>
              </span>
            ) : null}
            {timing ? <span className={timing.tone}>{timing.text}</span> : null}
            {reason ? <span className="text-warning">{reason}</span> : null}
          </div>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={previewId}
          onClick={() => setOpen((current) => !current)}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronDown
            size={14}
            strokeWidth={1.8}
            aria-hidden="true"
            className={cn("transition-transform", open && "rotate-180")}
          />
          {open ? <Trans>Hide message</Trans> : <Trans>Show message</Trans>}
        </button>
        {open ? (
          <div id={previewId} className="mt-2 max-w-xl" data-testid="sequence-step-message">
            <StepPreview step={draft} data={data} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * A sequence as a timeline: the steps on a line, each marked with its channel's logo and by whether it went out, is
 * next or is still waiting, and each opening to the message as the person will get it: a WhatsApp chat, an e-mail or
 * a LinkedIn message. The decisions the status allows sit under the header.
 */
export function SequenceTimeline({
  sequence,
  contacts,
  senderName,
  onAction,
}: {
  sequence: Sequence;
  contacts: readonly Contact[];
  senderName?: string | undefined;
  onAction: (action: SequenceAction, id: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const statuses = useStatusLabels();
  const note = useSequenceNote(sequence);
  const when = useWhen(sequence.schedule.timezone);
  const steps = [...sequence.steps].sort((a, b) => a.order - b.order);
  const drafts = draftsOf(sequence);
  const nextOrder = sequence.nextStep?.order;
  const next = steps.find((step) => step.order === nextOrder);
  const sent = steps.filter((step) => step.status === "sent").length;
  return (
    <article
      aria-label={sequence.name}
      className="flex flex-col gap-5 rounded-xl border border-border/60 bg-card p-5"
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="font-sans text-base font-medium">
            <Link to={`/app/sequencias/${sequence.id}`} className="hover:underline">
              {sequence.name}
            </Link>
          </h2>
          <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
            {statuses[sequence.status]}
          </span>
          {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
          <span className="ms-auto">
            <AccountCadenceWorkflowLink sequence={sequence} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{t`${sent} of ${steps.length} sent`}</span>
          {next ? (
            <span>
              {t`Next: ${next.title}`}
              {next.scheduledAt ? (
                <>
                  {" · "}
                  <span className="font-medium text-foreground">{when(next.scheduledAt)}</span>
                </>
              ) : null}
            </span>
          ) : null}
        </div>
      </header>
      <ol className="flex flex-col">
        {steps.map((step, index) => {
          const draft = drafts[index];
          if (!draft) return null;
          const state = stateOf(step, nextOrder);
          const contact = contacts.find((item) => item.id === step.contactId);
          return (
            <Step
              key={step.id}
              step={step}
              draft={draft}
              state={state}
              last={index === steps.length - 1}
              timezone={sequence.schedule.timezone}
              defaultOpen={state === "next" || steps.length === 1}
              data={{
                account: { name: sequence.accountName, domain: sequence.accountDomain },
                contact: contact ?? undefined,
                sender: { name: senderName },
              }}
            />
          );
        })}
      </ol>
      <SequenceActions sequence={sequence} onAction={onAction} />
    </article>
  );
}
