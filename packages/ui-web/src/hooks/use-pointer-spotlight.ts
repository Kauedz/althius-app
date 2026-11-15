import type * as React from "react";
import { useCallback } from "react";

/**
 * Updates CSS spotlight coordinates (`--spot-x`, `--spot-y`) directly on the element so
 * `.ui-spotlight-card` tracks the pointer with zero React re-renders.
 */
export function usePointerSpotlight<T extends HTMLElement = HTMLElement>() {
  const onPointerMove = useCallback((event: React.PointerEvent<T>) => {
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    element.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
    element.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
    element.dataset.spotlight = "active";
  }, []);

  const onPointerLeave = useCallback((event: React.PointerEvent<T>) => {
    delete event.currentTarget.dataset.spotlight;
  }, []);

  return { onPointerMove, onPointerLeave };
}
