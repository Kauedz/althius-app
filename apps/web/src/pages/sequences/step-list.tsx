import type { ProjectedStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, Clock, Plus } from "lucide-react";
import { Fragment } from "react";
import type { StepDraft } from "./sequence-draft";
import { totalWait } from "./sequence-draft";
import { useChannelLabels } from "./sequence-labels";

/** The steps of a sequence in order, with the wait between them; picking one opens it in the editor. */
export function StepList({
  steps,
  sent,
  selected,
  onSelect,
  onAdd,
  schedules,
}: {
  steps: StepDraft[];
  /** Whether each step already went out. */
  sent: boolean[];
  selected: number;
  onSelect: (index: number) => void;
  /** Offered only while the sequence can still change. */
  onAdd?: (() => void) | undefined;
  /** Projected or actual schedule for each step. */
  schedules?: ProjectedStep[] | undefined;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const count = steps.length;
  const days = totalWait(steps);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-label tracking-wide text-muted-foreground uppercase">
        {count === 1 ? t`${count} step` : t`${count} steps`}
        {" · "}
        {days === 1 ? t`${days} business day` : t`${days} business days`}
      </p>
      <ol className="flex flex-col gap-1">
        {steps.map((step, index) => {
          const schedule = schedules?.[index];
          return (
            <Fragment key={index}>
              {index > 0 && step.delayDays > 0 ? (
                <li className="flex items-center gap-2 py-1.5 pl-2.5 text-xs text-muted-foreground">
                  <Clock aria-hidden="true" className="size-3.5" />
                  <span>
                    {step.delayDays === 1
                      ? t`Wait ${step.delayDays} business day`
                      : t`Wait ${step.delayDays} business days`}
                  </span>
                  {schedule && !sent[index] ? (
                    <span className="font-mono text-[11px] text-muted-foreground/80">
                      (→ {schedule.isToday ? t`Today` : schedule.day} {t`at`} {schedule.time})
                    </span>
                  ) : null}
                </li>
              ) : null}
              <li>
                <button
                  type="button"
                  aria-current={index === selected ? "step" : undefined}
                  onClick={() => onSelect(index)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    index === selected && "border-primary/50 bg-accent",
                  )}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full border border-border text-xs">
                    {sent[index] ? (
                      <Check aria-label={t`Sent`} className="size-3.5 text-success" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium leading-snug">{step.title || t`New step`}</span>
                    {schedule ? (
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        {sent[index] ? (
                          <span className="text-success">
                            {t`Sent ${schedule.day} at ${schedule.time}`}
                          </span>
                        ) : (
                          <>
                            <Clock aria-hidden="true" className="size-3 shrink-0" />
                            <span>
                              {schedule.isToday
                                ? t`Today at ${schedule.time}`
                                : `${schedule.day} ${t`at`} ${schedule.time}`}
                            </span>
                          </>
                        )}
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
