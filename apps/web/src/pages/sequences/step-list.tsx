import type { SequenceStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, Clock, GitBranch, Plus } from "lucide-react";
import { Fragment } from "react";
import { ChannelMark } from "./channel-mark";
import type { StepDraft } from "./sequence-draft";
import { totalWait } from "./sequence-draft";
import { useChannelLabels, useLinkedinKindLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";

/** The steps of a sequence in order, with the wait between them; picking one opens it in the editor. */
export function StepList({
  steps,
  sent,
  selected,
  onSelect,
  onAdd,
  agenda,
  timezone,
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
}) {
  const { t } = useLingui();
  const when = useWhen(timezone ?? "America/Sao_Paulo");
  const reasonOf = useWaitReason();
  const channels = useChannelLabels();
  const kinds = useLinkedinKindLabels();
  const count = steps.length;
  const days = totalWait(steps);
  const inviteIndex = steps.findIndex(
    (s) =>
      s.channel === "linkedin" &&
      (s.linkedinKind === "connection" || s.linkedinKind === "connection_note"),
  );
  const splitIndex = inviteIndex >= 0 && steps.length > inviteIndex + 2 ? inviteIndex + 2 : -1;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-label tracking-wide text-muted-foreground uppercase">
        {count === 1 ? t`${count} step` : t`${count} steps`}
        {" · "}
        {days === 1 ? t`${days} business day` : t`${days} business days`}
      </p>
      <ol className="relative flex flex-col gap-1.5">
        {steps.map((step, index) => {
          const planned = agenda?.[index];
          const inferredBranch =
            step.branch ??
            (splitIndex >= 0 && index >= splitIndex
              ? step.channel === "linkedin" && step.linkedinKind === "message"
                ? "yes"
                : "no"
              : undefined);
          return (
            <Fragment key={index}>
              {index === splitIndex ? (
                <li className="flex flex-col items-center gap-1 py-1.5" aria-hidden="true">
                  <div className="h-2.5 w-px bg-border" />
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground shadow-2xs">
                    <GitBranch className="size-3 text-primary" />
                    <span>{kinds.connection}</span>
                  </div>
                  <div className="grid w-full grid-cols-2 gap-2 pt-1">
                    <div className="h-2 rounded-t border-t border-l border-success/40" />
                    <div className="h-2 rounded-t border-t border-r border-warning/40" />
                  </div>
                </li>
              ) : null}
              {index > 0 && step.delayDays > 0 ? (
                <li className="flex items-center gap-2 py-1 pl-3 text-xs text-muted-foreground">
                  <Clock aria-hidden="true" className="size-3.5" />
                  <span>
                    {step.delayDays === 1
                      ? t`Wait ${step.delayDays} business day`
                      : t`Wait ${step.delayDays} business days`}
                  </span>
                </li>
              ) : null}
              <li
                className={cn(
                  inferredBranch === "yes" && "pr-3",
                  inferredBranch === "no" && "pl-3",
                )}
              >
                <button
                  type="button"
                  aria-current={index === selected ? "step" : undefined}
                  onClick={() => onSelect(index)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl border border-border/80 bg-background/80 p-3 text-left text-sm shadow-2xs transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    inferredBranch === "yes" && "border-l-2 border-l-success/60",
                    inferredBranch === "no" && "border-l-2 border-l-warning/60",
                    index === selected && "border-primary ring-2 ring-primary/15 bg-accent/40",
                  )}
                >
                  <span className="relative grid size-7 shrink-0 place-items-center rounded-full border border-border bg-card text-xs">
                    {sent[index] ? (
                      <Check aria-label={t`Sent`} className="size-3.5 text-success" />
                    ) : (
                      <ChannelMark channel={step.channel} size={15} />
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium leading-snug">
                      {step.title || t`New step`}
                    </span>
                    {step.body ? (
                      <span className="truncate text-xs text-muted-foreground">{step.body}</span>
                    ) : null}
                    {planned ? (
                      <span className="flex flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground">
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
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {channels[step.channel]}
                  </span>
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
      {onAdd ? (
        <Button variant="outline" size="sm" onClick={onAdd} className="self-start">
          <Plus aria-hidden="true" />
          {t`Add step`}
        </Button>
      ) : null}
    </div>
  );
}
