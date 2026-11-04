import { cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";

/** How far a finger must drag (px) to change the card at the centre. */
const DRAG_MIN = 40;

/** Where the shelf starts: near the middle, never past the third card, so both sides have neighbours. */
function initialCentre(total: number): number {
  return Math.max(0, Math.min(2, Math.floor((total - 1) / 2)));
}

/** The pose of a card by its distance to the centre: the centre faces front, its neighbours turn inwards and fade. */
function pose(
  distance: number,
  width: number,
): { transform: string; opacity: number; zIndex: number } {
  const far = Math.abs(distance);
  if (distance === 0)
    return { transform: "translateX(0) translateZ(40px) scale(1.04)", opacity: 1, zIndex: 100 };
  const step = (width || 240) * 0.62;
  const turn = distance < 0 ? 38 : -38;
  return {
    transform: `translateX(${distance * step}px) translateZ(${-far * 90}px) rotateY(${turn}deg) scale(${1 - far * 0.06})`,
    // Opaque up to the second neighbour so one card's text never shows through another; then they fade.
    opacity: far > 3 ? 0 : far === 3 ? 0.5 : 1,
    zIndex: 100 - far,
  };
}

/**
 * A 3D cover-flow shelf: one card at the centre, its neighbours turned in perspective. The arrows, the arrow keys,
 * a drag and a click on a side card change the centre; the card at the centre opens normally. Inspired by the
 * "3D Cover Flow" of amicro (MIT), as in the prototype.
 */
export function SignalShelf({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const list = useRef<HTMLUListElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const dragStart = useRef<number | null>(null);
  const dragged = useRef(false);
  const centre = Math.min(chosen ?? initialCentre(total), Math.max(total - 1, 0));

  // Each card's pose is read from the DOM: the children are <li> of whatever kind the page puts on the shelf.
  useLayoutEffect(() => {
    const items = Array.from(list.current?.children ?? []) as HTMLElement[];
    if (items.length !== total) setTotal(items.length);
    const current = Math.min(chosen ?? initialCentre(items.length), Math.max(items.length - 1, 0));
    items.forEach((item, index) => {
      const next = pose(index - current, item.offsetWidth);
      item.style.transform = next.transform;
      item.style.opacity = String(next.opacity);
      item.style.zIndex = String(next.zIndex);
      item.style.pointerEvents = next.opacity === 0 ? "none" : "";
      if (index === current) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    });
  }, [children, chosen, total]);

  const move = (steps: number) =>
    setChosen(Math.min(Math.max(centre + steps, 0), Math.max(total - 1, 0)));
  const indexOf = (target: EventTarget) => {
    const item = (target as HTMLElement).closest?.(".signal-shelf > li");
    return item ? Array.prototype.indexOf.call(list.current?.children ?? [], item) : -1;
  };

  // A tap on a side card brings it to the centre instead of opening it; after a drag the click does not count.
  const onClick = (event: MouseEvent<HTMLUListElement>) => {
    const index = indexOf(event.target);
    if (dragged.current || (index >= 0 && index !== centre)) {
      event.preventDefault();
      event.stopPropagation();
      if (!dragged.current && index >= 0) setChosen(index);
    }
    dragged.current = false;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key === "ArrowLeft") move(-1);
    if (event.key === "ArrowRight") move(1);
  };
  // With the keyboard (Tab), the card that takes focus comes to the centre.
  const onFocus = (event: { target: EventTarget }) => {
    let byKeyboard = false;
    try {
      byKeyboard = (event.target as HTMLElement).matches(":focus-visible");
    } catch {
      byKeyboard = false;
    }
    const index = indexOf(event.target);
    if (byKeyboard && index >= 0 && index !== centre) setChosen(index);
  };
  const onPointerDown = (event: PointerEvent<HTMLUListElement>) => {
    dragStart.current = event.clientX;
    dragged.current = false;
  };
  const onPointerUp = (event: PointerEvent<HTMLUListElement>) => {
    if (dragStart.current === null) return;
    const shift = event.clientX - dragStart.current;
    dragStart.current = null;
    if (Math.abs(shift) < DRAG_MIN) return;
    dragged.current = true;
    move(shift < 0 ? 1 : -1);
  };

  const arrow =
    "grid size-8 place-items-center rounded-full border border-border text-muted-foreground transition-colors hover:border-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-40";
  return (
    <section
      id={`shelf-${id}`}
      aria-labelledby={`shelf-title-${id}`}
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="relative flex items-center justify-center">
        <h2
          id={`shelf-title-${id}`}
          className="px-10 text-center text-lg font-light tracking-wide uppercase sm:px-14"
        >
          {title}
        </h2>
        <div className="absolute right-0 flex shrink-0 gap-1">
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={centre <= 0}
            aria-label={t`Back in ${title}`}
            className={arrow}
          >
            <ChevronLeft strokeWidth={1.8} className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={centre >= total - 1}
            aria-label={t`Forward in ${title}`}
            className={arrow}
          >
            <ChevronRight strokeWidth={1.8} className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <ul
        ref={list}
        aria-label={title}
        className="signal-shelf"
        onClickCapture={onClick}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          dragStart.current = null;
        }}
      >
        {children}
      </ul>
      {total > 1 ? (
        <div className="flex justify-center gap-1.5" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              className={cn(
                "h-1 rounded-full transition-all duration-300",
                index === centre ? "w-4 bg-primary" : "w-1 bg-border",
              )}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
