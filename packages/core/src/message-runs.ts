import { isPeerReceiptBlocks } from "./message-visibility.js";
import type { ThreadItem, VoiceChatMessage } from "./voice-chat-groups.js";

/** Longer than this between two messages and the second one names its author again. */
const RUN_GAP_MS = 5 * 60_000;

type RunMessage = VoiceChatMessage & { botId?: string | null };

/**
 * The messages that carry on the one drawn just before them, by the same author, so a chat can leave out their name
 * and avatar and read as one run. A voice chat card, a message the list does not draw, a peer receipt, or an id in
 * `breaks` (a time separator, the unread line) ends the run, as does a pause longer than a few minutes.
 */
export function continuedMessageIds<T extends RunMessage>(
  items: readonly ThreadItem<T>[],
  options: {
    breaks: ReadonlySet<string>;
    /** Whether the list draws this message at all. */
    shown: (message: T) => boolean;
    /** Who wrote a person's message in a shared chat; two people never share a run. */
    authorOf?: (message: T) => string | undefined;
  },
): Set<string> {
  const continued = new Set<string>();
  let previous: T | undefined;
  for (const item of items) {
    if (item.kind !== "message") {
      previous = undefined;
      continue;
    }
    const message = item.message;
    if (!options.shown(message)) continue;
    if (isPeerReceiptBlocks(message.blocks)) {
      previous = undefined;
      continue;
    }
    if (
      previous &&
      !options.breaks.has(message.id) &&
      previous.role === message.role &&
      (previous.botId ?? null) === (message.botId ?? null) &&
      options.authorOf?.(previous) === options.authorOf?.(message) &&
      withinGap(previous.createdAt, message.createdAt)
    ) {
      continued.add(message.id);
    }
    previous = message;
  }
  return continued;
}

function withinGap(before: string | undefined, after: string | undefined): boolean {
  if (!before || !after) return true;
  const gap = Date.parse(after) - Date.parse(before);
  return Number.isFinite(gap) && gap <= RUN_GAP_MS;
}
