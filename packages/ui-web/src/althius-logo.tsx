import { ALTHIUS_MARK } from "@althius/ui-tokens";
import { cn } from "./lib/utils.js";

// The word starts 4x after the dot and its capitals stand 3.2x tall (manual v2.0 grid).
const WORD_X = ALTHIUS_MARK.width + 4;
// Where Oswald 600 at this size ends, measured in the browser; the box hugs the drawing so the
// logo centers on its ink.
const LOGO_WIDTH = 25.5;

function MarkShapes() {
  const { cx, cy, r } = ALTHIUS_MARK.dot;
  return (
    <>
      <path d={ALTHIUS_MARK.symbol} fill="currentColor" />
      <circle cx={cx} cy={cy} r={r} fill="var(--primary)" />
    </>
  );
}

/** The symbol alone: the stem follows the text color and the dot is the primary color. */
export function AlthiusMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${ALTHIUS_MARK.width} ${ALTHIUS_MARK.height}`}
      role="img"
      aria-label="Althius"
      className={cn("h-6 w-auto", className)}
    >
      <MarkShapes />
    </svg>
  );
}

/** The symbol and the word, for headers and entry screens. */
export function AlthiusLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${LOGO_WIDTH} ${ALTHIUS_MARK.height}`}
      role="img"
      aria-label="Althius"
      overflow="visible"
      className={cn("h-6 w-auto", className)}
    >
      <MarkShapes />
      <text
        x={WORD_X}
        y={4.36}
        fill="currentColor"
        fontSize={3.95}
        letterSpacing={0.25}
        className="font-heading font-semibold"
      >
        ALTHIUS
      </text>
    </svg>
  );
}
