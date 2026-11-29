import type { ThreadMessage } from "@althius/contracts";
import type { ToolStepKind } from "@althius/core";
import { currentToolStepKind, workTrail } from "@althius/core";
import { Trans } from "@lingui/react/macro";
import { Check } from "lucide-react";
import { workStatusDoneLabel, workStatusLabel } from "../lib/work-status-label";

type Steps = readonly { label: string }[] | undefined;

/** A single friendly line describing a step kind. Reused by live status glyphs and step lines. */
export function toolStepLabel(kind: ToolStepKind): string {
  return workStatusLabel(kind);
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
 * What a finished reply did, as a short list the person can open: "Searched for companies", "Built the buying
 * committee". Only kinds of work from a fixed list of lines. Which tool, provider or model was behind a step, how many
 * steps there were and what the bot wrote between them are never shown, and neither is any reasoning.
 */
function WorkTrail({ steps }: { steps: Steps }) {
  const lines = workTrail(steps).flatMap((kind) => {
    const line = workStatusDoneLabel(kind);
    return line ? [{ kind, line }] : [];
  });
  if (lines.length === 0) return null;
  return (
    <details data-testid="work-trail" className="group w-fit max-w-full text-[13px]">
      <summary className="cursor-pointer list-none text-muted-foreground transition-colors select-none hover:text-foreground focus-brand">
        <Trans>How I got here</Trans>
      </summary>
      <ul className="mt-1.5 space-y-1 border-s border-border/60 ps-3">
        {lines.map(({ kind, line }) => (
          <li key={kind} className="flex items-center gap-2 text-foreground/75">
            <Check aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            {line}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * What the person sees while a bot uses tools: a live, friendly line about the work ("Looking up company
 * data…"), and once the reply is done a short "How I got here" list of the kinds of work. Which tool, which
 * provider and how many steps are never shown.
 */
export function ToolActivityDisclosure({ live, steps }: { live: boolean; steps?: Steps }) {
  if (!live) return <WorkTrail steps={steps} />;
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
