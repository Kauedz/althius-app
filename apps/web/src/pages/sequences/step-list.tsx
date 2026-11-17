import type {
  Sequence,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  SequenceStep,
} from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, Clock, Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { CSSProperties } from "react";
import { Fragment } from "react";
import { ChannelMark } from "./channel-mark";
import type { StepDraft } from "./sequence-draft";
import { totalWait } from "./sequence-draft";
import { useBranchLabels, useChannelLabels, useConditionLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";

function senderInitials(name: string | undefined): string {
  return (name ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** The wait and the plus sign that sit between two cards, drawn the same in the trunk and in a branch. */
function Gap({ children }: { children?: ReactNode }) {
  return (
    <li aria-hidden={children ? undefined : "true"} className="flex flex-col items-center">
      <div aria-hidden="true" className="h-3 w-px bg-border" />
      {children}
      <div aria-hidden="true" className="h-3 w-px bg-border" />
    </li>
  );
}

/**
 * The steps of a sequence in order, with the wait between them; picking one opens it in the editor. When a step waits
 * on a question (was the invitation accepted?) the steps of each answer are drawn side by side, and the person says
 * how the question turned out, so only the steps of that answer go on.
 */
export function StepList({
  steps,
  sent,
  selected,
  onSelect,
  onAdd,
  agenda,
  timezone,
  senderName,
  outcomes,
  onAnswer,
}: {
  steps: StepDraft[];
  /** Whether each step already went out. */
  sent: boolean[];
  selected: number;
  onSelect: (index: number) => void;
  /** Offered only while the sequence can still change. */
  onAdd?: (() => void) | undefined;
  /** When each step goes out (or went out) and what holds it back, as the sender planned it. */
  agenda?: Pick<SequenceStep, "scheduledAt" | "sentAt" | "waitReason" | "waitDetail">[] | undefined;
  /** The time zone the times are shown in. */
  timezone?: string | undefined;
  senderName?: string | undefined;
  /** What was answered to each question of the tree so far. */
  outcomes?: Sequence["outcomes"] | undefined;
  /** Offered only while the sequence is approved and not ended; saying how a question turned out cannot be undone. */
  onAnswer?: ((condition: SequenceCondition, outcome: SequenceBranch) => void) | undefined;
}) {
  const { t } = useLingui();
  const when = useWhen(timezone ?? "America/Sao_Paulo");
  const reasonOf = useWaitReason();
  const channels = useChannelLabels();
  const questions = useConditionLabels();
  const answers = useBranchLabels();
  const count = steps.length;
  const days = totalWait(steps);
  const initials = senderInitials(senderName);

  // The tree starts at the first step that waits on a question; what comes before it is the trunk.
  const gateAt = steps.findIndex((step) => Boolean(step.condition));
  const question = gateAt >= 0 ? steps[gateAt]?.condition : undefined;
  const indices = steps.map((_, index) => index);
  const trunk = gateAt >= 0 ? indices.slice(0, gateAt) : indices;
  const branchOf = (index: number): SequenceBranch => steps[index]?.branch ?? "yes";
  const onBranch = (answer: SequenceBranch) =>
    indices.filter(
      (index) =>
        index >= gateAt && steps[index]?.condition === question && branchOf(index) === answer,
    );
  const trailing =
    gateAt >= 0
      ? indices.filter((index) => index >= gateAt && steps[index]?.condition !== question)
      : [];
  const answered = question ? outcomes?.[question] : undefined;

  const card = (index: number, leftOut = false) => {
    const step = steps[index];
    if (!step) return null;
    const planned = agenda?.[index];
    const subtitle =
      (step.channel === "email" ? step.subject || step.body : step.body) || channels[step.channel];
    return (
      <>
        {index > 0 && step.delayDays > 0 ? (
          <Gap>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs text-foreground">
              <Clock aria-hidden="true" className="size-3 text-muted-foreground" />
              {step.delayDays === 1
                ? t`Wait ${step.delayDays} business day`
                : t`Wait ${step.delayDays} business days`}
            </span>
          </Gap>
        ) : index > 0 ? (
          <Gap />
        ) : null}
        <li
          style={{ "--stagger-index": index } as CSSProperties}
          className={cn("rb-stagger-item w-full", leftOut && "opacity-50")}
        >
          <button
            type="button"
            aria-current={index === selected ? "step" : undefined}
            onClick={() => onSelect(index)}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl border border-border/80 bg-card p-3.5 text-left text-sm transition-colors hover:border-foreground/30 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              index === selected && "border-foreground bg-card shadow-xs ring-1 ring-foreground/15",
            )}
          >
            <span className="sr-only">{index + 1}</span>
            <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-muted/40 text-xs">
              {sent[index] ? (
                <Check aria-label={t`Sent`} className="size-4 text-success" />
              ) : (
                <ChannelMark channel={step.channel as SequenceChannel} size={18} />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-semibold leading-snug text-foreground">
                {step.title || t`New step`}
              </span>
              <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
              {leftOut ? (
                <span className="mt-0.5 text-[11px] text-muted-foreground">
                  {t`Left out: the other answer was chosen`}
                </span>
              ) : planned ? (
                <span className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground">
                  {sent[index] && planned.sentAt ? (
                    <span className="text-success">{t`Sent ${when(planned.sentAt)}`}</span>
                  ) : planned.scheduledAt ? (
                    <>
                      <Clock aria-hidden="true" className="size-3 shrink-0" />
                      <span>{when(planned.scheduledAt)}</span>
                    </>
                  ) : null}
                  {!sent[index] && reasonOf(planned) ? (
                    <span className="text-warning">{reasonOf(planned)}</span>
                  ) : null}
                </span>
              ) : null}
            </span>
            {step.channel !== "linkedin" && initials ? (
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground"
              >
                {initials}
              </span>
            ) : null}
            <span className="sr-only">{channels[step.channel]}</span>
          </button>
        </li>
      </>
    );
  };

  const column = (answer: SequenceBranch) => {
    const list = onBranch(answer);
    const leftOut = Boolean(answered) && answered !== answer;
    return (
      <div key={answer} className="flex min-w-0 flex-col items-center">
        <span
          className={cn(
            "rounded-full border px-3 py-0.5 text-xs font-semibold",
            answer === "yes"
              ? "border-success/30 bg-success/15 text-success"
              : "border-warning/30 bg-warning/15 text-warning",
          )}
        >
          {answers[answer]}
        </span>
        <ol className="mt-2 flex w-full flex-col items-center">
          {list.map((index) => (
            <Fragment key={index}>{card(index, leftOut)}</Fragment>
          ))}
        </ol>
        {list.length === 0 ? (
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {t`No steps on this branch`}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <div
      className="flex flex-col items-center gap-3 rounded-2xl border border-border/80 bg-background/60 p-4 sm:p-5"
      style={{
        backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
        backgroundSize: "16px 16px",
      }}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <p className="text-label tracking-wide text-muted-foreground uppercase">
          {count === 1 ? t`${count} step` : t`${count} steps`}
          {" · "}
          {days === 1 ? t`${days} business day` : t`${days} business days`}
        </p>
      </div>

      <ol className="flex w-full max-w-[19rem] flex-col items-center">
        {trunk.map((index) => (
          <Fragment key={index}>{card(index)}</Fragment>
        ))}
      </ol>

      {question ? (
        <>
          <div className="flex w-full flex-col items-center">
            {trunk.length > 0 ? <div aria-hidden="true" className="h-3 w-px bg-border" /> : null}
            <fieldset className="inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground shadow-2xs">
              <legend className="sr-only">{questions[question]}</legend>
              <span aria-hidden="true">{questions[question]}</span>
              {answered ? (
                <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
                  {answers[answered]}
                </span>
              ) : onAnswer ? (
                (["yes", "no"] as const).map((answer) => (
                  <Button
                    key={answer}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onAnswer(question, answer)}
                  >
                    {answers[answer]}
                  </Button>
                ))
              ) : null}
            </fieldset>
            {!answered && onAnswer ? (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {t`The steps below wait for your answer.`}
              </p>
            ) : null}
            <div aria-hidden="true" className="h-3 w-px bg-border" />
            <div
              aria-hidden="true"
              className="hidden w-1/2 justify-between border-t border-border sm:flex"
            >
              <div className="h-3 w-px bg-border" />
              <div className="h-3 w-px bg-border" />
            </div>
          </div>
          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
            {column("yes")}
            {column("no")}
          </div>
          {trailing.length > 0 ? (
            <ol className="flex w-full max-w-[19rem] flex-col items-center">
              {trailing.map((index) => (
                <Fragment key={index}>{card(index)}</Fragment>
              ))}
            </ol>
          ) : null}
        </>
      ) : null}

      {onAdd ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onAdd}
          className="mt-2 w-full justify-center rounded-xl bg-card"
        >
          <Plus aria-hidden="true" />
          {t`Add step`}
        </Button>
      ) : null}
    </div>
  );
}
