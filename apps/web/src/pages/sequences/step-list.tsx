import type {
  Sequence,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  SequenceStep,
} from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, Clock, GitBranch, Plus } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Fragment, useState } from "react";
import { ChannelMark } from "./channel-mark";
import type { StepDraft } from "./sequence-draft";
import { totalWait } from "./sequence-draft";
import { useBranchLabels, useChannelLabels, useConditionLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";
import "./step-pipeline.css";

type FlowFocus = "idle" | "lit" | "dim";
type EdgeTone = "default" | "sent" | "active" | "yes" | "no";
type HoverTarget = { kind: "step"; index: number } | { kind: "gate" } | null;

function senderInitials(name: string | undefined): string {
  return (name ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Vertical SVG connector between two pipeline nodes, carrying a traveling data pulse and optional wait pill. */
function EdgeGap({
  tone = "default",
  flow = "idle",
  skipped = false,
  pulse = false,
  pulseDelayMs = 0,
  children,
}: {
  tone?: EdgeTone;
  flow?: FlowFocus;
  skipped?: boolean;
  pulse?: boolean;
  pulseDelayMs?: number;
  children?: ReactNode;
}) {
  const pulseStyle = { "--sp-pulse-delay": `${pulseDelayMs}ms` } as CSSProperties;
  const line = (height: number, delayOffset = 0) => (
    <svg
      aria-hidden="true"
      width="12"
      height={height}
      viewBox={`0 0 12 ${height}`}
      className="shrink-0 overflow-visible"
    >
      <line
        x1="6"
        y1="0"
        x2="6"
        y2={height}
        pathLength={1}
        vectorEffect="non-scaling-stroke"
        data-tone={tone}
        data-flow={flow}
        data-skipped={skipped ? "true" : undefined}
        className="sp-edge-base"
      />
      {pulse && !skipped ? (
        <line
          x1="6"
          y1="0"
          x2="6"
          y2={height}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          data-tone={tone}
          data-flow={flow}
          style={{ "--sp-pulse-delay": `${pulseDelayMs + delayOffset}ms` } as CSSProperties}
          className="sp-edge-pulse"
        />
      ) : null}
    </svg>
  );

  return (
    <li
      aria-hidden={children ? undefined : "true"}
      className="flex flex-col items-center"
      style={pulseStyle}
    >
      {children ? (
        <>
          {line(14, 0)}
          {children}
          {line(14, 240)}
        </>
      ) : (
        line(24, 0)
      )}
    </li>
  );
}

/** Smooth cubic-Bezier SVG fork from the decision gateway into the Yes (left) and No (right) branches. */
function BranchForkSvg({
  yesFlow,
  noFlow,
  yesSkipped,
  noSkipped,
  yesPulse,
  noPulse,
  yesTone,
  noTone,
}: {
  yesFlow: FlowFocus;
  noFlow: FlowFocus;
  yesSkipped: boolean;
  noSkipped: boolean;
  yesPulse: boolean;
  noPulse: boolean;
  yesTone: EdgeTone;
  noTone: EdgeTone;
}) {
  const yesPath = "M 50 0 C 50 22, 25 18, 25 40";
  const noPath = "M 50 0 C 50 22, 75 18, 75 40";
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="hidden h-10 w-full overflow-visible sm:block"
      >
        <path
          d={yesPath}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          data-tone={yesTone}
          data-flow={yesFlow}
          data-skipped={yesSkipped ? "true" : undefined}
          className="sp-edge-base"
        />
        <path
          d={noPath}
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          data-tone={noTone}
          data-flow={noFlow}
          data-skipped={noSkipped ? "true" : undefined}
          className="sp-edge-base"
        />
        {yesPulse && !yesSkipped ? (
          <path
            d={yesPath}
            pathLength={1}
            vectorEffect="non-scaling-stroke"
            data-tone={yesTone}
            data-flow={yesFlow}
            style={{ "--sp-pulse-delay": "180ms" } as CSSProperties}
            className="sp-edge-pulse"
          />
        ) : null}
        {noPulse && !noSkipped ? (
          <path
            d={noPath}
            pathLength={1}
            vectorEffect="non-scaling-stroke"
            data-tone={noTone}
            data-flow={noFlow}
            style={{ "--sp-pulse-delay": "420ms" } as CSSProperties}
            className="sp-edge-pulse"
          />
        ) : null}
      </svg>
      <svg
        aria-hidden="true"
        width="12"
        height="16"
        viewBox="0 0 12 16"
        className="shrink-0 overflow-visible sm:hidden"
      >
        <line
          x1="6"
          y1="0"
          x2="6"
          y2="16"
          pathLength={1}
          vectorEffect="non-scaling-stroke"
          data-tone="active"
          className="sp-edge-base"
        />
      </svg>
    </>
  );
}

/** Smooth cubic-Bezier SVG merge joining branches back into trailing unconditional steps. */
function BranchMergeSvg({
  yesFlow,
  noFlow,
  yesSkipped,
  noSkipped,
}: {
  yesFlow: FlowFocus;
  noFlow: FlowFocus;
  yesSkipped: boolean;
  noSkipped: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className="hidden h-8 w-full overflow-visible sm:block"
    >
      <path
        d="M 25 0 C 25 18, 50 14, 50 32"
        pathLength={1}
        vectorEffect="non-scaling-stroke"
        data-flow={yesFlow}
        data-skipped={yesSkipped ? "true" : undefined}
        className="sp-edge-base"
      />
      <path
        d="M 75 0 C 75 18, 50 14, 50 32"
        pathLength={1}
        vectorEffect="non-scaling-stroke"
        data-flow={noFlow}
        data-skipped={noSkipped ? "true" : undefined}
        className="sp-edge-base"
      />
    </svg>
  );
}

/**
 * The steps of a sequence laid out as an interactive pipeline workflow graph: nodes sit on a dotted canvas linked by
 * smooth SVG data-flow connectors, the active/selected step runs a border beam, and hovering any step highlights its
 * upstream and downstream path. Picking a step opens it in the editor; when a step waits on a question, each answer's
 * branch splits cleanly side by side.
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
  const [hovered, setHovered] = useState<HoverTarget>(null);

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
  const yesList = question ? onBranch("yes") : [];
  const noList = question ? onBranch("no") : [];
  const trailing =
    gateAt >= 0
      ? indices.filter((index) => index >= gateAt && steps[index]?.condition !== question)
      : [];
  const answered = question ? outcomes?.[question] : undefined;

  // Determine which branch (if any) a given step belongs to, for upstream/downstream hover focus.
  const branchOfStep = (index: number): SequenceBranch | null => {
    if (!question || index < gateAt) return null;
    if (steps[index]?.condition !== question) return null;
    return branchOf(index);
  };

  const hoveredBranch: SequenceBranch | null =
    hovered?.kind === "step" ? branchOfStep(hovered.index) : null;

  const selectedBranch: SequenceBranch | null = branchOfStep(selected);

  const branchFocus = (answer: SequenceBranch): FlowFocus => {
    const leftOut = Boolean(answered) && answered !== answer;
    if (!hovered) return "idle";
    if (hoveredBranch) return hoveredBranch === answer ? "lit" : "dim";
    return leftOut ? "dim" : "lit";
  };

  const stepFocus = (index: number, leftOut: boolean): FlowFocus => {
    if (!hovered) return "idle";
    const b = branchOfStep(index);
    if (b) {
      if (hoveredBranch) return hoveredBranch === b ? "lit" : "dim";
      return leftOut ? "dim" : "lit";
    }
    return "lit";
  };

  const gateFocus: FlowFocus = hovered ? "lit" : "idle";

  const hasOutgoing = (index: number, list: readonly number[], positionInList: number): boolean => {
    if (positionInList < list.length - 1) return true;
    const b = branchOfStep(index);
    if (b) return trailing.length > 0;
    if (gateAt >= 0 && index < gateAt) return true;
    return false;
  };

  const card = (
    index: number,
    options: {
      leftOut?: boolean;
      compact?: boolean;
      showTopEdge?: boolean;
      hasTopPort?: boolean;
      hasBottomPort?: boolean;
      branch?: SequenceBranch | null;
      positionInList?: number;
    } = {},
  ) => {
    const {
      leftOut = false,
      compact = false,
      showTopEdge = index > 0,
      hasTopPort = index > 0,
      hasBottomPort = false,
      branch = null,
      positionInList = index,
    } = options;
    const step = steps[index];
    if (!step) return null;
    const planned = agenda?.[index];
    const isSent = Boolean(sent[index]);
    const isSelected = index === selected;
    const focus = stepFocus(index, leftOut);
    const subtitle =
      (step.channel === "email" ? step.subject || step.body : step.body) || channels[step.channel];
    const statusKind = leftOut ? "skipped" : isSent ? "sent" : isSelected ? "active" : "waiting";

    const edgeTone: EdgeTone = isSent
      ? "sent"
      : branch === "yes"
        ? "yes"
        : branch === "no"
          ? "no"
          : isSelected
            ? "active"
            : "default";
    const edgePulse =
      !leftOut &&
      (isSelected ||
        isSent ||
        focus === "lit" ||
        (branch !== null && (answered === branch || selectedBranch === branch)));

    return (
      <>
        {showTopEdge && step.delayDays > 0 ? (
          <EdgeGap
            tone={edgeTone}
            flow={focus}
            skipped={leftOut}
            pulse={edgePulse}
            pulseDelayMs={positionInList * 260}
          >
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/95 px-2.5 py-0.5 text-xs text-foreground shadow-2xs transition-opacity",
                focus === "dim" && "opacity-35",
                leftOut && "opacity-50",
              )}
            >
              <Clock aria-hidden="true" className="size-3 text-muted-foreground" />
              {step.delayDays === 1
                ? t`Wait ${step.delayDays} business day`
                : t`Wait ${step.delayDays} business days`}
            </span>
          </EdgeGap>
        ) : showTopEdge ? (
          <EdgeGap
            tone={edgeTone}
            flow={focus}
            skipped={leftOut}
            pulse={edgePulse}
            pulseDelayMs={positionInList * 260}
          />
        ) : null}
        <li
          style={{ "--stagger-index": index } as CSSProperties}
          className={cn("rb-stagger-item w-full", leftOut && "opacity-50")}
        >
          <div
            data-selected={isSelected ? "true" : undefined}
            data-state={isSent ? "sent" : undefined}
            data-flow={focus}
            className="sp-node-shell w-full"
          >
            {hasTopPort ? <span aria-hidden="true" className="sp-port sp-port-top" /> : null}
            <button
              type="button"
              aria-current={isSelected ? "step" : undefined}
              onClick={() => onSelect(index)}
              onMouseEnter={() => setHovered({ kind: "step", index })}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered({ kind: "step", index })}
              onBlur={() => setHovered(null)}
              className={cn(
                "sp-node-card flex w-full items-center text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                compact ? "gap-2.5 px-3 py-2.5" : "gap-3 p-3.5",
              )}
            >
              <span className="sr-only">{index + 1}</span>
              <span
                className={cn(
                  "relative grid shrink-0 place-items-center rounded-lg border border-border/60 bg-muted/50 text-xs",
                  compact ? "size-8" : "size-9",
                )}
              >
                {isSent ? (
                  <Check aria-label={t`Sent`} className="size-4 text-success" />
                ) : (
                  <ChannelMark channel={step.channel as SequenceChannel} size={compact ? 16 : 18} />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" data-status={statusKind} className="sp-status-dot" />
                  <span className="truncate font-medium leading-snug text-foreground">
                    {step.title || t`New step`}
                  </span>
                </span>
                <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
                {leftOut ? (
                  <span className="mt-0.5 text-xs text-muted-foreground">
                    {t`Left out: the other answer was chosen`}
                  </span>
                ) : planned ? (
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                    {isSent && planned.sentAt ? (
                      <span className="text-success">{t`Sent ${when(planned.sentAt)}`}</span>
                    ) : planned.scheduledAt ? (
                      <>
                        <Clock aria-hidden="true" className="size-3 shrink-0" />
                        <span>{when(planned.scheduledAt)}</span>
                      </>
                    ) : null}
                    {!isSent && reasonOf(planned) ? (
                      <span className="text-warning">{reasonOf(planned)}</span>
                    ) : null}
                  </span>
                ) : null}
              </span>
              {step.channel !== "linkedin" && initials ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid shrink-0 place-items-center rounded-full border border-border/60 bg-muted font-medium text-muted-foreground",
                    compact ? "size-6 text-[11px]" : "size-7 text-xs",
                  )}
                >
                  {initials}
                </span>
              ) : null}
              <span className="sr-only">{channels[step.channel]}</span>
            </button>
            {hasBottomPort ? <span aria-hidden="true" className="sp-port sp-port-bottom" /> : null}
          </div>
        </li>
      </>
    );
  };

  const column = (answer: SequenceBranch, list: readonly number[]) => {
    const leftOut = Boolean(answered) && answered !== answer;
    const focus = branchFocus(answer);
    return (
      <div
        key={answer}
        className={cn(
          "flex min-w-0 flex-col items-center transition-opacity",
          focus === "dim" && "opacity-45",
        )}
      >
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-medium transition-colors",
            answer === "yes"
              ? "border-success/35 bg-success/15 text-success"
              : "border-warning/35 bg-warning/15 text-warning",
            leftOut && "opacity-50",
          )}
        >
          <span
            aria-hidden="true"
            className={cn("size-1.5 rounded-full", answer === "yes" ? "bg-success" : "bg-warning")}
          />
          {answers[answer]}
        </span>
        <ol className="flex w-full flex-col items-center">
          {list.map((index, pos) => (
            <Fragment key={index}>
              {card(index, {
                leftOut,
                compact: true,
                showTopEdge: true,
                hasTopPort: true,
                hasBottomPort: hasOutgoing(index, list, pos),
                branch: answer,
                positionInList: pos,
              })}
            </Fragment>
          ))}
        </ol>
        {list.length === 0 ? (
          <p className="mt-2.5 rounded-lg border border-dashed border-border/70 px-3 py-2 text-center text-xs text-muted-foreground">
            {t`No steps on this branch`}
          </p>
        ) : null}
      </div>
    );
  };

  const yesLeftOut = Boolean(answered) && answered !== "yes";
  const noLeftOut = Boolean(answered) && answered !== "no";
  const yesBranchFocus = branchFocus("yes");
  const noBranchFocus = branchFocus("no");
  const yesTone: EdgeTone =
    answered === "yes" || yesBranchFocus === "lit" || selectedBranch === "yes" ? "yes" : "default";
  const noTone: EdgeTone =
    answered === "no" || noBranchFocus === "lit" || selectedBranch === "no" ? "no" : "default";
  const yesPulse =
    !yesLeftOut &&
    (answered === "yes" ||
      yesBranchFocus === "lit" ||
      selectedBranch === "yes" ||
      (!answered && yesList.length > 0));
  const noPulse =
    !noLeftOut &&
    (answered === "no" ||
      noBranchFocus === "lit" ||
      selectedBranch === "no" ||
      (!answered && noList.length > 0));

  const trunkDone = trunk.length > 0 && trunk.every((index) => sent[index]);

  return (
    <div className="sp-canvas flex flex-col items-center gap-0 rounded-2xl border border-border/80 p-4 sm:p-5">
      <div className="mb-3 flex w-full items-center justify-between gap-2">
        <p className="text-label text-muted-foreground">
          {count === 1 ? t`${count} step` : t`${count} steps`}
          {" · "}
          {days === 1 ? t`${days} business day` : t`${days} business days`}
        </p>
      </div>

      <ol className="flex w-full max-w-[20rem] flex-col items-center">
        {trunk.map((index, pos) => (
          <Fragment key={index}>
            {card(index, {
              showTopEdge: pos > 0,
              hasTopPort: pos > 0,
              hasBottomPort: hasOutgoing(index, trunk, pos),
              positionInList: pos,
            })}
          </Fragment>
        ))}
      </ol>

      {question ? (
        <>
          <div className="flex w-full flex-col items-center">
            {trunk.length > 0 ? (
              <svg
                aria-hidden="true"
                width="12"
                height="20"
                viewBox="0 0 12 20"
                className="shrink-0 overflow-visible"
              >
                <line
                  x1="6"
                  y1="0"
                  x2="6"
                  y2="20"
                  pathLength={1}
                  vectorEffect="non-scaling-stroke"
                  data-tone={trunkDone ? "sent" : "active"}
                  data-flow={gateFocus}
                  className="sp-edge-base"
                />
                <line
                  x1="6"
                  y1="0"
                  x2="6"
                  y2="20"
                  pathLength={1}
                  vectorEffect="non-scaling-stroke"
                  data-tone={trunkDone ? "sent" : "active"}
                  data-flow={gateFocus}
                  className="sp-edge-pulse"
                />
              </svg>
            ) : null}

            <fieldset
              data-flow={gateFocus}
              data-awaiting={!answered && onAnswer ? "true" : undefined}
              onMouseEnter={() => setHovered({ kind: "gate" })}
              onMouseLeave={() => setHovered(null)}
              className="sp-gate inline-flex flex-wrap items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-foreground"
            >
              {trunk.length > 0 ? (
                <span aria-hidden="true" className="sp-port sp-port-top" />
              ) : null}
              <legend className="sr-only">{questions[question]}</legend>
              <GitBranch aria-hidden="true" className="size-3.5 text-muted-foreground" />
              <span aria-hidden="true">{questions[question]}</span>
              {answered ? (
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 font-medium",
                    answered === "yes"
                      ? "border-success/35 bg-success/15 text-success"
                      : "border-warning/35 bg-warning/15 text-warning",
                  )}
                >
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
              <span aria-hidden="true" className="sp-port sp-port-bottom" />
            </fieldset>

            {!answered && onAnswer ? (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {t`The steps below wait for your answer.`}
              </p>
            ) : null}

            <BranchForkSvg
              yesFlow={yesBranchFocus}
              noFlow={noBranchFocus}
              yesSkipped={yesLeftOut}
              noSkipped={noLeftOut}
              yesPulse={yesPulse}
              noPulse={noPulse}
              yesTone={yesTone}
              noTone={noTone}
            />
          </div>

          <div className="grid w-full grid-cols-1 gap-3.5 sm:grid-cols-2">
            {column("yes", yesList)}
            {column("no", noList)}
          </div>

          {trailing.length > 0 ? (
            <>
              <BranchMergeSvg
                yesFlow={yesBranchFocus}
                noFlow={noBranchFocus}
                yesSkipped={yesLeftOut}
                noSkipped={noLeftOut}
              />
              <ol className="flex w-full max-w-[20rem] flex-col items-center">
                {trailing.map((index, pos) => (
                  <Fragment key={index}>
                    {card(index, {
                      showTopEdge: true,
                      hasTopPort: true,
                      hasBottomPort: hasOutgoing(index, trailing, pos),
                      positionInList: pos,
                    })}
                  </Fragment>
                ))}
              </ol>
            </>
          ) : null}
        </>
      ) : null}

      {onAdd ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onAdd}
          className="mt-4 w-full justify-center rounded-xl bg-card"
        >
          <Plus aria-hidden="true" />
          {t`Add step`}
        </Button>
      ) : null}
    </div>
  );
}
