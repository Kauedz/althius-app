import type { MessageBlock } from "@althius/contracts";
import { isExactNoResponse } from "./silent-reply.js";

// Ported from OpenBot src/backend/agent/routine-quiet-runs.ts and adapted to the
// Althius run model: a routine run with nothing new ends with no chat bubble,
// no unread and no notification. Models often write prose instead of an exact
// token, so a tool call is the main path and the markers are aliases.

/** OpenBot's marker for a routine run with nothing new. */
export const ROUTINE_NO_UPDATE_MARKER = "[[no-update]]";

/** Hermes-style alias some models emit for the same thing. */
export const HERMES_SILENT_MARKER = "[silent]";

/** The tool a routine run calls when there is nothing new to report. */
export const ROUTINE_NO_UPDATE_TOOL = "routine_no_update";

/** Text a quiet run may end with: the markers or NO_RESPONSE, once or repeated. */
const QUIET_ANSWER = /^(?:(?:\[\[no-update\]\]|\[silent\]|NO_RESPONSE)\s*)+$/i;

/** True when the trimmed text is only a no-update marker (or the NO_RESPONSE sentinel). */
export function isNoUpdateAnswer(text: string): boolean {
  const answer = text.trim();
  return answer.length > 0 && (QUIET_ANSWER.test(answer) || isExactNoResponse(answer));
}

/** While streaming: the text so far could still turn into a marker, so do not show it yet. */
export function mayBecomeNoUpdateAnswer(text: string): boolean {
  const answer = text.trim().toLowerCase();
  if (!answer) return true;
  return (
    ROUTINE_NO_UPDATE_MARKER.startsWith(answer) ||
    HERMES_SILENT_MARKER.startsWith(answer) ||
    "no_response".startsWith(answer)
  );
}

/**
 * Blocks that only describe the work (steps, plan, progress) and never count as
 * something reported to the person. Everything else (a file, an image, a question,
 * a card, results) keeps the turn in the chat.
 */
const WORK_NOTE_KINDS: ReadonlySet<MessageBlock["kind"]> = new Set<MessageBlock["kind"]>([
  "text",
  "steps",
  "progress",
  "plan",
  "meta",
  "subagent",
  "child_bot",
  "cloud_agent",
]);

function reportsSomething(blocks: readonly MessageBlock[]): boolean {
  return blocks.some((block) => !WORK_NOTE_KINDS.has(block.kind));
}

export interface QuietRoutineReply {
  assembled: string;
  blocks: MessageBlock[];
  /** True when the run ends with nothing for the person: no bubble, no unread, no notification. */
  quiet: boolean;
}

/**
 * Settles the final reply of a run that may stay silent.
 *
 * - The run called `routine_no_update` and reported nothing else: every text
 *   answer is dropped and the run is quiet, whatever prose the model wrote.
 * - The final text is only a marker: the same.
 * - The run also produced a file, an image, a question or another real block:
 *   that block stays; only marker-only text is dropped.
 */
export function settleQuietRoutineReply(
  assembled: string,
  blocks: MessageBlock[],
  noUpdateCalled: boolean,
): QuietRoutineReply {
  const blockText = blocks
    .filter((block): block is Extract<MessageBlock, { kind: "text" }> => block.kind === "text")
    .map((block) => block.text)
    .join("");
  const visible = assembled.trim() || blockText.trim();
  const markerOnly =
    isNoUpdateAnswer(visible) && (!blockText.trim() || isNoUpdateAnswer(blockText));
  if (!noUpdateCalled && !markerOnly) return { assembled, blocks, quiet: false };
  if (reportsSomething(blocks)) {
    if (!markerOnly) return { assembled, blocks, quiet: false };
    return {
      assembled: "",
      blocks: blocks.filter((block) => block.kind !== "text"),
      quiet: false,
    };
  }
  return {
    assembled: "",
    blocks: blocks.filter((block) => block.kind !== "text"),
    quiet: true,
  };
}
