import { cn } from "@althius/ui-web/lib/utils";
import type * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

type Highlight = { top: number; height: number; destructive: boolean; glide: boolean };

/**
 * One highlight for a whole menu: it glides between the items for the pointer and jumps for the keyboard, instead
 * of each item lighting up on its own. Give the popup the `handlers`, render `element` as its first child, and make
 * the popup `relative` so the highlight is placed against it.
 */
export function useGlideHighlight(itemSelector: string) {
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const pointer = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const move = useCallback(
    (event: React.SyntheticEvent<HTMLElement>) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const item = target?.closest<HTMLElement>(itemSelector);
      window.clearTimeout(timer.current);
      if (!item || !event.currentTarget.contains(item)) {
        // A short grace period keeps the highlight gliding across separators and the gaps between items.
        timer.current = window.setTimeout(() => setHighlight(null), pointer.current ? 70 : 0);
        return;
      }
      const glide = pointer.current;
      setHighlight((current) => ({
        top: item.offsetTop,
        height: item.offsetHeight,
        destructive: item.dataset.variant === "destructive",
        glide: glide && current !== null,
      }));
    },
    [itemSelector],
  );

  const handlers = {
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      pointer.current = true;
      move(event);
    },
    onFocus: (event: React.FocusEvent<HTMLElement>) => move(event),
    onPointerLeave: () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setHighlight(null), 70);
    },
    onKeyDownCapture: () => {
      pointer.current = false;
    },
  };

  const element = (
    <span
      aria-hidden="true"
      data-slot="glide-highlight"
      className={cn(
        "pointer-events-none absolute inset-x-1 top-0 rounded-md bg-accent transition-[transform,height,opacity] duration-150 ease-out motion-reduce:transition-none",
        highlight?.destructive && "bg-destructive/10 dark:bg-destructive/20",
        !highlight?.glide && "transition-none",
      )}
      style={{
        transform: `translateY(${highlight?.top ?? 0}px)`,
        height: highlight?.height ?? 0,
        opacity: highlight ? 1 : 0,
      }}
    />
  );

  return { handlers, element };
}

/** What counts as an item for each kind of popup. */
export const MENU_ITEM_SELECTOR =
  "[role='menuitem'],[role='menuitemcheckbox'],[role='menuitemradio']";
export const OPTION_SELECTOR = "[role='option']";
