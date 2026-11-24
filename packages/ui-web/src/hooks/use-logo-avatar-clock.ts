import type { RefObject } from "react";
import { useLayoutEffect, useRef } from "react";

/**
 * Infinite CSS tracks share one elapsed active time per avatar, so a changed activity never
 * restarts the float or the pulse. Paused time does not count. No JavaScript runs per frame.
 */
export function useLogoAvatarClock(
  ref: RefObject<SVGSVGElement | null>,
  mode: string,
  running: boolean,
  animated: boolean,
) {
  const clock = useRef<{ last: number; elapsed: number; running: boolean } | null>(null);
  // A new mode starts new CSS animations, which must be synced again.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const now = Number(document.timeline?.currentTime ?? 0);
    const previous = clock.current;
    const elapsed = previous
      ? previous.elapsed + (previous.running ? Math.max(0, now - previous.last) : 0)
      : 0;
    clock.current = { last: now, elapsed, running };
    // Static avatars have no tracks to sync; skipping avoids a style flush per change.
    if (!animated) return;
    for (const animation of element.getAnimations?.({ subtree: true }) ?? []) {
      if (animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY) continue;
      if (running) animation.startTime = now - elapsed;
      else animation.currentTime = elapsed;
    }
  }, [animated, mode, ref, running]);
}
