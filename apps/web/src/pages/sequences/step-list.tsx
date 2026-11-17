import type { SequenceChannel, SequenceStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, ChevronDown, Clock, Info, MoreHorizontal, Plus } from "lucide-react";
import { Fragment, useState } from "react";
import { ChannelMark } from "./channel-mark";
import type { StepDraft } from "./sequence-draft";
import { totalWait } from "./sequence-draft";
import { useChannelLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";

function senderInitials(name: string | undefined): string {
  if (!name?.trim()) return "KZ";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function visualChannelOf(step: Pick<StepDraft, "channel" | "title">): SequenceChannel {
  if (/\blinkedin\b/i.test(step.title)) return "linkedin";
  if (/\bwhats\s*app\b/i.test(step.title)) return "whatsapp";
  return step.channel;
}

/** The steps of a sequence in order, with the wait between them; picking one opens it in the editor. */
export function StepList({
  steps,
  sent,
  selected,
  onSelect,
  onAdd,
  agenda,
  timezone,
  senderName,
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
}) {
  const { t } = useLingui();
  const when = useWhen(timezone ?? "America/Sao_Paulo");
  const reasonOf = useWaitReason();
  const channels = useChannelLabels();
  const count = steps.length;
  const days = totalWait(steps);
  const initials = senderInitials(senderName);
  const [selectedBranch, setSelectedBranch] = useState<"yes" | "no">("yes");
  const dayNumbers = steps.map((_, idx) =>
    steps.slice(1, idx + 1).reduce((sum, s) => sum + s.delayDays, 2),
  );

  // Split into the 2-column Sim / Não tree whenever the sequence has 2 or more steps
  const splitIndex = steps.length >= 4 ? 2 : steps.length >= 2 ? 1 : -1;
  const trunkIndices =
    splitIndex >= 0
      ? Array.from({ length: splitIndex }, (_, i) => i)
      : Array.from({ length: steps.length }, (_, i) => i);
  const branchIndices =
    splitIndex >= 0
      ? Array.from({ length: steps.length - splitIndex }, (_, i) => splitIndex + i)
      : [];
  const noBranchIndices = branchIndices.filter((idx) => {
    const item = steps[idx];
    return item && !(visualChannelOf(item) === "linkedin" && item.linkedinKind === "message");
  });
  const fallbackNoIndices =
    noBranchIndices.length > 0 ? noBranchIndices : branchIndices;
  const hasLinkedinFirstAfterSplit =
    branchIndices.length > 1 &&
    steps[branchIndices[0] ?? -1] !== undefined &&
    visualChannelOf(steps[branchIndices[0]!]!) === "linkedin";

  const renderCardContent = (
    step: StepDraft,
    index: number,
    opts?: { timingLabel?: string; approxDay?: boolean },
  ) => {
    const planned = agenda?.[index];
    const dayNumber = dayNumbers[index] ?? 2;
    const vChannel = visualChannelOf(step);
    const subtitle =
      (step.channel === "email" ? step.subject || step.body : step.body) || channels[step.channel];
    return (
      <>
        <span className="sr-only">{index + 1}</span>
        <div className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
          {opts?.timingLabel ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock aria-hidden="true" className="size-3.5" />
              <span>{opts.timingLabel}</span>
            </span>
          ) : index === 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock aria-hidden="true" className="size-3.5" />
              <span>1 dia após o início</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs text-foreground">
              <Clock aria-hidden="true" className="size-3 text-muted-foreground" />
              <span>{`Esperar ${step.delayDays} ${step.delayDays === 1 ? "dia" : "dias"}`}</span>
              <ChevronDown aria-hidden="true" className="size-3 text-muted-foreground" />
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <span>{opts?.approxDay ? `~Dia ${dayNumber}` : `Dia ${dayNumber}`}</span>
            <MoreHorizontal aria-hidden="true" className="size-3.5 opacity-60" />
          </span>
        </div>
        <div className="mt-2.5 flex w-full items-center gap-3">
          <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-muted/40 text-xs">
            {sent[index] ? (
              <Check aria-label={t`Sent`} className="size-4 text-success" />
            ) : (
              <ChannelMark channel={vChannel} size={18} />
            )}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-semibold leading-snug text-foreground">
              {step.title || t`New step`}
            </span>
            <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
            {planned ? (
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
          </div>
          {vChannel !== "linkedin" ? (
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground"
            >
              {initials}
            </span>
          ) : null}
          <span className="sr-only">{channels[step.channel]}</span>
        </div>
      </>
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

      <div
        aria-hidden="true"
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-2xs"
      >
        <span>Início da cadência</span>
        <Info className="size-3.5 opacity-60" />
      </div>
      <div aria-hidden="true" className="-my-2 h-4 w-px bg-border" />

      <ol className="flex w-full flex-col items-center">
        {trunkIndices.map((index, pos) => {
          const step = steps[index];
          if (!step) return null;
          return (
            <Fragment key={index}>
              {index > 0 && step.delayDays > 0 ? (
                <li className="sr-only">
                  {step.delayDays === 1
                    ? t`Wait ${step.delayDays} business day`
                    : t`Wait ${step.delayDays} business days`}
                </li>
              ) : null}
              {pos > 0 ? (
                <li aria-hidden="true" className="h-4 w-px bg-border" />
              ) : null}
              <li className="w-full max-w-[19rem]">
                <button
                  type="button"
                  aria-current={index === selected ? "step" : undefined}
                  onClick={() => onSelect(index)}
                  className={cn(
                    "flex w-full flex-col rounded-2xl border border-border/90 bg-card p-3.5 text-left text-sm shadow-xs transition-all hover:border-sky-500/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    index === selected && "border-sky-500/80 ring-4 ring-sky-500/15",
                  )}
                >
                  {renderCardContent(step, index)}
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>

      {splitIndex >= 0 ? (
        <>
          <div aria-hidden="true" className="-my-3 flex w-full flex-col items-center">
            <div className="h-4 w-px bg-border" />
            <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground shadow-2xs">
              <Check className="size-3.5 text-foreground" />
              <span>Aceitou o convite?</span>
            </div>
            <div className="h-3.5 w-px bg-border" />
            <div className="flex w-1/2 justify-between border-t border-border">
              <div className="h-3.5 w-px bg-border" />
              <div className="h-3.5 w-px bg-border" />
            </div>
          </div>

          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Ramo Sim */}
            <div className="flex flex-col items-center">
              <span className="rounded-full border border-success/30 bg-success/15 px-3 py-0.5 text-xs font-semibold text-success">
                Sim
              </span>
              <span className="mt-1 text-xs font-medium text-foreground">
                Aceitou o convite
              </span>
              <div className="h-3 w-px bg-border" />
              <ol className="flex w-full flex-col items-center">
                {branchIndices.map((index, bPos) => {
                  const step = steps[index];
                  if (!step) return null;
                  const isFirstAfterAccept = bPos === 0 && visualChannelOf(step) === "linkedin";
                  return (
                    <Fragment key={index}>
                      {index > 0 && step.delayDays > 0 ? (
                        <li className="sr-only">
                          {step.delayDays === 1
                            ? t`Wait ${step.delayDays} business day`
                            : t`Wait ${step.delayDays} business days`}
                        </li>
                      ) : null}
                      {bPos > 0 ? (
                        <li aria-hidden="true" className="flex flex-col items-center">
                          <div className="h-3 w-px bg-border" />
                          <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs">
                            <Plus className="size-3" />
                          </span>
                          <div className="h-3 w-px bg-border" />
                        </li>
                      ) : null}
                      <li className="w-full">
                        <button
                          type="button"
                          aria-current={index === selected ? "step" : undefined}
                          onClick={() => {
                            setSelectedBranch("yes");
                            onSelect(index);
                          }}
                          className={cn(
                            "flex w-full flex-col rounded-2xl border border-border/90 bg-card p-3.5 text-left text-sm shadow-xs transition-all hover:border-sky-500/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            index === selected &&
                              selectedBranch === "yes" &&
                              "border-sky-500/80 ring-4 ring-sky-500/15",
                          )}
                        >
                          {renderCardContent(
                            step,
                            index,
                            isFirstAfterAccept
                              ? { timingLabel: "1 dia após o aceite", approxDay: true }
                              : undefined,
                          )}
                        </button>
                      </li>
                    </Fragment>
                  );
                })}
              </ol>
              <div aria-hidden="true" className="flex flex-col items-center">
                <div className="h-3 w-px bg-border" />
                <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs">
                  <Plus className="size-3" />
                </span>
                <div className="h-2.5 w-px bg-border" />
                <span className="rounded-full border border-border bg-card px-3 py-0.5 text-[11px] text-muted-foreground">
                  Fim
                </span>
              </div>
            </div>

            {/* Ramo Não */}
            <div className="flex flex-col items-center" aria-hidden="true">
              <span className="rounded-full border border-warning/30 bg-warning/15 px-3 py-0.5 text-xs font-semibold text-warning">
                Não
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-2xs">
                <Clock className="size-3" />
                <span>Não aceitou em 8 dias</span>
                <ChevronDown className="size-3 opacity-60" />
              </span>
              <div className={cn("w-px bg-border", hasLinkedinFirstAfterSplit ? "h-36" : "h-3")} />
              {fallbackNoIndices.map((index, nPos) => {
                const step = steps[index];
                if (!step) return null;
                return (
                  <Fragment key={`no-${index}`}>
                    {nPos > 0 ? (
                      <div className="flex flex-col items-center">
                        <div className="h-3 w-px bg-border" />
                        <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs">
                          <Plus className="size-3" />
                        </span>
                        <div className="h-3 w-px bg-border" />
                      </div>
                    ) : null}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedBranch("no");
                        onSelect(index);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedBranch("no");
                          onSelect(index);
                        }
                      }}
                      className={cn(
                        "flex w-full cursor-pointer flex-col rounded-2xl border border-border/90 bg-card p-3.5 text-left text-sm shadow-xs transition-all hover:border-sky-500/40",
                        index === selected &&
                          selectedBranch === "no" &&
                          "border-sky-500/80 ring-4 ring-sky-500/15",
                      )}
                    >
                      {renderCardContent(
                        step,
                        index,
                        nPos === 0 ? { timingLabel: "8 dias após o convite" } : undefined,
                      )}
                    </div>
                  </Fragment>
                );
              })}
              <div className="flex flex-col items-center">
                <div className="h-3 w-px bg-border" />
                <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs">
                  <Plus className="size-3" />
                </span>
                <div className="h-2.5 w-px bg-border" />
                <span className="rounded-full border border-border bg-card px-3 py-0.5 text-[11px] text-muted-foreground">
                  Fim
                </span>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div aria-hidden="true" className="-mt-3 flex flex-col items-center">
          <div className="h-3 w-px bg-border" />
          <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs">
            <Plus className="size-3" />
          </span>
          <div className="h-2.5 w-px bg-border" />
          <span className="rounded-full border border-border bg-card px-3 py-0.5 text-[11px] text-muted-foreground">
            Fim
          </span>
        </div>
      )}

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
