import type { Group } from "@althius/contracts";
import { displayName } from "@althius/core";
import { toast } from "@althius/ui-web";
import { t } from "@lingui/core/macro";
import { useEffect, useRef } from "react";
import { playNoticeSound } from "../../lib/notice-sound";

/**
 * Whether a group's change is someone naming you: a newer message from another person that carries your `@name` or
 * `@everyone`. Other messages only light the group's unread dot.
 */
export function groupMentionsYou(before: Group | undefined, now: Group): boolean {
  if (!before) return false;
  if (now.updatedAt <= before.updatedAt) return false;
  return Boolean(now.latest && !now.latest.byYou && now.latest.mentionsYou);
}

/**
 * Tells the person, in the app, when someone names them in a group they are not looking at: a toast with the author,
 * the group and the start of the message that opens the group, a soft sound, and a system notification while the app is
 * in the background. Reads the roster the shell already keeps fresh, so it covers every group and not only the open one.
 */
export function useGroupNotices(
  groups: readonly Group[],
  activeGroupId: string | undefined,
  openGroup: (groupId: string) => void,
) {
  const seen = useRef<Map<string, Group> | null>(null);
  const told = useRef(new Set<string>());
  const open = useRef(openGroup);
  open.current = openGroup;
  useEffect(() => {
    const previous = seen.current;
    seen.current = new Map(groups.map((group) => [group.id, group]));
    // The first roster is the starting point, not news.
    if (!previous) return;
    let sound = false;
    for (const group of groups) {
      if (!groupMentionsYou(previous.get(group.id), group)) continue;
      const key = `${group.id}:${group.updatedAt}`;
      if (told.current.has(key)) continue;
      told.current.add(key);
      const watching =
        group.id === activeGroupId && document.visibilityState === "visible" && document.hasFocus();
      if (watching) continue;
      const author = displayName(group.latest?.authorName, t`Someone`);
      const groupName = displayName(group.name, t`Group`);
      const title = t`${author} mentioned you in ${groupName}`;
      toast(title, {
        id: `group-mention-${key}`,
        description: group.preview || undefined,
        action: { label: t`Open`, onClick: () => open.current(group.id) },
      });
      sound = true;
      if (
        (document.visibilityState !== "visible" || !document.hasFocus()) &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(title, { body: group.preview || undefined, tag: key });
        } catch {
          // The toast is still there.
        }
      }
    }
    if (sound) playNoticeSound();
  }, [groups, activeGroupId]);
}
