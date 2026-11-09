import { useId } from "react";
import type { Point } from "../../components/scribble/primitives";
import { Colored, Ink, roundedSquare, tierForSize } from "../../components/scribble/primitives";

/**
 * Channel marks pick up the pencil hatch only once they are drawn at 40px (see BrandScribble).
 * A call and a meeting use the same pen, in the theme ink, at that size.
 */
export const TIMELINE_MARK = 40;

function markId(prefix: string, raw: string) {
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/** One handset, ear to mouth, hatched in the theme ink. */
const HANDSET: Point[] = [
  [16, 30],
  [30, 14],
  [48, 16],
  [54, 30],
  [46, 40],
  [54, 52],
  [68, 56],
  [84, 68],
  [78, 86],
  [60, 84],
  [50, 70],
  [38, 66],
  [30, 74],
  [16, 64],
  [12, 46],
];

export function PhoneScribble({ size = TIMELINE_MARK }: { size?: number }) {
  const id = markId("phone", useId());
  const tier = tierForSize(size);
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-mark="phone"
      className="shrink-0 overflow-visible text-foreground select-none"
      style={{ width: size, height: size }}
    >
      <Colored
        id={`${id}-handset`}
        shape={HANDSET}
        color="currentColor"
        tier={tier}
        seed={11}
        angle={42}
      />
    </svg>
  );
}

/** A calendar page with its two bindings, hatched in the theme ink. */
export function MeetingScribble({ size = TIMELINE_MARK }: { size?: number }) {
  const id = markId("meet", useId());
  const tier = tierForSize(size);
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-mark="meeting"
      className="shrink-0 overflow-visible text-foreground select-none"
      style={{ width: size, height: size }}
    >
      <Colored
        id={`${id}-page`}
        shape={roundedSquare(18, 14)}
        color="currentColor"
        tier={tier}
        seed={31}
        angle={-28}
      />
      <Ink
        points={[
          [34, 8],
          [34, 30],
        ]}
        tier={tier}
        width={7}
        seed={33}
        color="currentColor"
      />
      <Ink
        points={[
          [66, 8],
          [66, 30],
        ]}
        tier={tier}
        width={7}
        seed={37}
        color="currentColor"
      />
    </svg>
  );
}
