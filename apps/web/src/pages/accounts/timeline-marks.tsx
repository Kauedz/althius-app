import { type ReactNode, useId } from "react";
import { Colored, Ink, type Point, tierForSize } from "../../components/scribble/primitives";

/**
 * A call and a meeting have no brand, so they are drawn in the theme's ink with the same hand,
 * box and pen as `<ChannelMark />` in Contas remetentes: a colored-in shape and thick pen lines.
 * The shapes follow the app's own icons (lucide `phone` and `calendar`), so they read the same
 * as everywhere else. Cut-outs use the page color, so they stay open in light and in dark.
 */
const MARK = 20;

function Mark({
  mark,
  size,
  children,
}: {
  mark: "phone" | "meeting" | "note";
  size: number;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-mark={mark}
      className="shrink-0 overflow-visible text-foreground select-none"
      style={{ width: size, height: size }}
    >
      {children}
    </svg>
  );
}

const markId = (prefix: string, raw: string) => `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;

/** lucide `phone`, traced into the 0–100 box: earpiece top left, mouthpiece bottom right. */
const HANDSET: Point[] = [
  [57.7, 69.2],
  [61.9, 68.8],
  [65.7, 64.4],
  [69.7, 62.7],
  [84.3, 62.6],
  [90.5, 66.2],
  [92, 70.2],
  [91.9, 84.9],
  [90.2, 88.8],
  [85.3, 91.8],
  [72.2, 91.1],
  [59.4, 88],
  [47.4, 82.8],
  [36.4, 75.5],
  [20.7, 58.3],
  [14.9, 48.1],
  [10.9, 37.1],
  [8.4, 24.2],
  [8.3, 14],
  [11.7, 9.4],
  [17.3, 8],
  [30.5, 8.1],
  [36.3, 12.2],
  [37.4, 16.4],
  [37.2, 31],
  [30.8, 38.7],
  [30.6, 41.6],
  [41.2, 57.2],
];

export function PhoneScribble({ size = MARK }: { size?: number }) {
  const id = markId("phone", useId());
  return (
    <Mark mark="phone" size={size}>
      <Colored
        id={id}
        shape={HANDSET}
        color="currentColor"
        tier={tierForSize(size)}
        seed={51}
        angle={-45}
      />
    </Mark>
  );
}

/** lucide `calendar`: a page with two rings on top and the header line across. */
const PAGE: Point[] = [
  [24, 20],
  [76, 20],
  [86, 23],
  [90, 32],
  [90, 82],
  [86, 89],
  [76, 92],
  [24, 92],
  [14, 89],
  [10, 82],
  [10, 32],
  [14, 23],
];

export function MeetingScribble({ size = MARK }: { size?: number }) {
  const id = markId("meet", useId());
  const tier = tierForSize(size);
  const pen = tier === "sm" ? 11 : 9;
  const cut = tier === "sm" ? 7 : 6;
  return (
    <Mark mark="meeting" size={size}>
      <Colored id={id} shape={PAGE} color="currentColor" tier={tier} seed={61} angle={35} />
      {/* The page color, so the header line and the days stay open on either theme. */}
      <g className="text-background">
        <Ink
          points={[
            [14, 42],
            [86, 42],
          ]}
          tier={tier}
          width={cut}
          seed={62}
          color="currentColor"
        />
        {(
          [
            [32, 60],
            [50, 60],
            [68, 60],
            [32, 76],
            [50, 76],
          ] as const
        ).map(([x, y], index) => (
          <Ink
            key={`${x}-${y}`}
            points={[
              [x, y],
              [x + 0.5, y + 0.5],
            ]}
            tier={tier}
            width={cut * 1.25}
            seed={63 + index}
            color="currentColor"
          />
        ))}
      </g>
      <Ink
        points={[
          [32, 6],
          [32, 26],
        ]}
        tier={tier}
        width={pen}
        seed={70}
        color="currentColor"
      />
      <Ink
        points={[
          [68, 6],
          [68, 26],
        ]}
        tier={tier}
        width={pen}
        seed={71}
        color="currentColor"
      />
    </Mark>
  );
}

/** lucide `sticky-note`-like: a page with a folded corner and two written lines, for a note on the account. */
const SHEET: Point[] = [
  [20, 10],
  [64, 10],
  [86, 32],
  [86, 84],
  [80, 90],
  [20, 90],
  [14, 84],
  [14, 16],
];

export function NoteScribble({ size = MARK }: { size?: number }) {
  const id = markId("note", useId());
  const tier = tierForSize(size);
  const cut = tier === "sm" ? 7 : 6;
  return (
    <Mark mark="note" size={size}>
      <Colored id={id} shape={SHEET} color="currentColor" tier={tier} seed={81} angle={-35} />
      <g className="text-background">
        <Ink
          points={[
            [28, 50],
            [70, 50],
          ]}
          tier={tier}
          width={cut}
          seed={82}
          color="currentColor"
        />
        <Ink
          points={[
            [28, 68],
            [58, 68],
          ]}
          tier={tier}
          width={cut}
          seed={83}
          color="currentColor"
        />
        <Ink
          points={[
            [62, 12],
            [62, 34],
            [84, 34],
          ]}
          tier={tier}
          width={cut * 0.8}
          seed={84}
          color="currentColor"
        />
      </g>
    </Mark>
  );
}
