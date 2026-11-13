import type { Bot } from "@althius/contracts";
import { displayName } from "@althius/core";
import { toast } from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { useEffect, useRef } from "react";
import { playNoticeSound } from "../../lib/notice-sound";

const WORKING = new Set(["queued", "leased", "running"]);

/** What a bot's status change means to the person, or nothing when it is not worth a notice. */
export function rosterNoticeKind(
  before: string | undefined,
  now: string,
): "done" | "failed" | "waiting" | null {
  if (before === undefined || before === now) return null;
  if (now === "waiting_input") return "waiting";
  if (!WORKING.has(before)) return null;
  if (now === "failed") return "failed";
  return WORKING.has(now) ? null : "done";
}

/**
 * Tells the person, in the app, when a bot they are not looking at finishes, fails or waits for an answer: a toast
 * that opens its chat, and a soft sound. Reads the roster the shell already keeps fresh, so it covers every chat and
 * not only the one open. A bot the person turned notifications off for stays quiet.
 */
export function useRosterNotices(
  bots: readonly Bot[],
  activeBotId: string | undefined,
  openChat: (botId: string) => void,
) {
  const seen = useRef<Map<string, string> | null>(null);
  const open = useRef(openChat);
  open.current = openChat;
  useEffect(() => {
    const previous = seen.current;
    seen.current = new Map(bots.map((bot) => [bot.id, bot.status]));
    // The first roster is the starting point, not news.
    if (!previous) return;
    let sound = false;
    for (const bot of bots) {
      if (!bot.notifyOnFinish) continue;
      const kind = rosterNoticeKind(previous.get(bot.id), bot.status);
      if (!kind) continue;
      const watching =
        bot.id === activeBotId && document.visibilityState === "visible" && document.hasFocus();
      if (watching) continue;
      const name = displayName(bot.name, t`Bot`);
      const message =
        kind === "waiting"
          ? t`${name} needs your answer`
          : kind === "failed"
            ? t`${name} stopped with an error`
            : t`${name} finished`;
      toast(message, {
        id: `roster-${bot.id}-${kind}`,
        action: { label: t`Open`, onClick: () => open.current(bot.id) },
      });
      sound = true;
    }
    if (sound) playNoticeSound();
  }, [bots, activeBotId]);
}
