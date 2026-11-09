import { type ReactNode, useId } from "react";
import { roundedSquare, scribble, sketch } from "../../components/scribble/primitives";

/**
 * Same 20px box as `<ChannelMark />` in Contas remetentes. The pencil there is a light
 * edge, so these stay open: a wash, a wide hatch, and a thin outline in the theme ink.
 */
const MARK = 20;
const HATCH = 2;
const HATCH_GAP = 16;

function markId(prefix: string, raw: string) {
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function Mark({ mark, children }: { mark: "phone" | "meeting"; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={MARK}
      height={MARK}
      aria-hidden="true"
      data-mark={mark}
      className="shrink-0 overflow-visible text-foreground select-none"
      style={{ width: MARK, height: MARK }}
    >
      {children}
    </svg>
  );
}

/** Hatch clipped to a white shape in the mask, so the page shows between the strokes. */
function Hatched({ id, mask, seed }: { id: string; mask: ReactNode; seed: number }) {
  return (
    <>
      <mask id={id}>
        <rect width="100" height="100" fill="black" />
        {mask}
      </mask>
      <g mask={`url(#${id})`}>
        <rect width="100" height="100" fill="currentColor" opacity={0.16} />
        <path
          d={scribble([0, 0, 100, 100], 36, HATCH_GAP, seed)}
          fill="none"
          stroke="currentColor"
          strokeWidth={HATCH}
          strokeLinecap="round"
          opacity={0.45}
        />
      </g>
    </>
  );
}

/**
 * A handset seen from the side: a round ear, a narrower neck, a round mouth.
 * Kept as one filled outline so it still reads at 20px.
 */
const HANDSET =
  "M22 38C16 24 30 8 46 14C58 18 56 34 44 38L58 54C66 60 72 62 80 72C92 86 80 98 66 92C54 86 54 72 46 64L32 48C24 42 24 44 22 38Z";

export function PhoneScribble() {
  const id = markId("phone", useId());
  return (
    <Mark mark="phone">
      <Hatched id={id} seed={11} mask={<path d={HANDSET} fill="white" />} />
      <path
        d={HANDSET}
        fill="none"
        stroke="currentColor"
        strokeWidth={3.2}
        strokeLinejoin="round"
      />
    </Mark>
  );
}

const PAGE = roundedSquare(16, 14);

export function MeetingScribble() {
  const id = markId("meet", useId());
  const page = sketch(PAGE, 31, 1.3);
  return (
    <Mark mark="meeting">
      <Hatched id={id} seed={31} mask={<path d={page} fill="white" />} />
      <path
        d={sketch(
          [
            [34, 6],
            [34, 28],
          ],
          33,
          0.8,
          false,
        )}
        fill="none"
        stroke="currentColor"
        strokeWidth={6}
        strokeLinecap="round"
      />
      <path
        d={sketch(
          [
            [66, 6],
            [66, 28],
          ],
          37,
          0.8,
          false,
        )}
        fill="none"
        stroke="currentColor"
        strokeWidth={6}
        strokeLinecap="round"
      />
    </Mark>
  );
}
