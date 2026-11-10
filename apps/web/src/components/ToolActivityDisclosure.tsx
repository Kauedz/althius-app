import type { ThreadMessage } from "@althius/contracts";
import type { ToolStepKind } from "@althius/core";
import { currentToolStepKind } from "@althius/core";
import { t } from "@lingui/core/macro";

type Steps = readonly { label: string }[] | undefined;

/** A single friendly line describing a step kind. Reused by live status glyphs and step lines. */
export function toolStepLabel(kind: ToolStepKind): string {
  switch (kind) {
    case "company":
      return t`Looking up company data…`;
    case "jobs":
      return t`Analyzing job posts…`;
    case "ads":
      return t`Checking ads…`;
    case "reviews":
      return t`Reading reviews…`;
    case "contacts":
      return t`Enriching contacts…`;
    case "signals":
      return t`Collecting signals…`;
    case "message":
      return t`Preparing the message…`;
    case "memory":
      return t`Recalling the conversation…`;
    case "chart":
      return t`Building the chart…`;
    case "files":
      return t`Organizing the data…`;
    default:
      return t`Working…`;
  }
}

/** The friendly line for what the bot is doing right now. Never the tool, provider or step count. */
function StepLine({ kind }: { kind: ToolStepKind }) {
  return <>{toolStepLabel(kind)}</>;
}

/** Three soft dots that keep moving, so a long step never looks stuck. Still for reduced motion. */
function WorkingDots() {
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-[3px]">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1.5 bg-current opacity-60 motion-safe:animate-bounce motion-reduce:opacity-40"
          style={{ borderRadius: 9999, animationDelay: `${delay}ms`, animationDuration: "1s" }}
        />
      ))}
    </span>
  );
}

/**
 * What the person sees while a bot uses tools: a live, friendly line about the work ("Looking up company
 * data…"). Which tool, which provider and how many steps are never shown, and nothing remains once the run ends.
 */
export function ToolActivityDisclosure({ live, steps }: { live: boolean; steps?: Steps }) {
  if (!live) return null;
  const kind = currentToolStepKind(steps);
  return (
    <div
      data-testid="tool-activity"
      data-live
      data-step={kind}
      role="status"
      aria-live="polite"
      className="flex min-h-6 w-fit items-center gap-2 py-0.5 text-[13px] font-medium text-foreground/75"
    >
      <WorkingDots />
      <span className="motion-safe:animate-pulse">
        <StepLine kind={kind} />
      </span>
    </div>
  );
}

/** A tools-only message: a plain muted line between messages, not a chat bubble. */
export function StandaloneToolActivity({ live, steps }: { live: boolean; steps?: Steps }) {
  if (!live) return null;
  return (
    <div className="flex justify-start" dir="ltr" data-testid="tool-activity-line">
      <div className="max-w-full min-w-0 ps-1">
        <ToolActivityDisclosure live={live} steps={steps} />
      </div>
    </div>
  );
}

/** A bot message whose only visible blocks are tool cards: one slim line per card, no bubble. */
export function ToolOnlyNarration({
  blocks,
  live,
}: {
  blocks: readonly ThreadMessage["blocks"][number][];
  live: boolean;
}) {
  return (
    <>
      {blocks.map((block, i) =>
        block.kind === "steps" ? (
          <StandaloneToolActivity key={i} live={live} steps={block.steps} />
        ) : null,
      )}
    </>
  );
}
