import type { ThreadMessage } from "@althius/contracts";
import { Trans } from "@lingui/react/macro";

/**
 * What the person sees while a bot uses tools: only that it is working. Which tool, which provider and how many
 * steps are never shown, and nothing remains once the run ends.
 */
export function ToolActivityDisclosure({ live }: { live: boolean }) {
  if (!live) return null;
  return (
    <div
      data-testid="tool-activity"
      data-live
      className="flex min-h-6 w-fit items-center gap-2 py-0.5 text-[13px] font-medium text-foreground/75"
    >
      <span>
        <Trans>Working…</Trans>
      </span>
    </div>
  );
}

/** A tools-only message: a plain muted line between messages, not a chat bubble. */
export function StandaloneToolActivity({ live }: { live: boolean }) {
  if (!live) return null;
  return (
    <div className="flex justify-start" dir="ltr" data-testid="tool-activity-line">
      <div className="max-w-full min-w-0 ps-1">
        <ToolActivityDisclosure live={live} />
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
        block.kind === "steps" ? <StandaloneToolActivity key={i} live={live} /> : null,
      )}
    </>
  );
}
