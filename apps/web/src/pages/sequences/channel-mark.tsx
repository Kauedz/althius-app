import type { SequenceChannel } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";
import { useId } from "react";

/**
 * Third-party brand colors, kept here and nowhere else: they are other companies' marks, not the product's
 * palette, so they do not belong among the semantic tokens.
 */
const WHATSAPP_GREEN = "#25D366";
const LINKEDIN_BLUE = "#0A66C2";
const GMAIL = { blue: "#4285F4", green: "#34A853", yellow: "#FBBC04", red: "#EA4335" };
/** The logos' own white (the "in", the handset), not the theme's foreground: it sits on the brand color. */
const PAPER = "#FFFFFF";

type Point = readonly [x: number, y: number];
type Tier = "sm" | "lg";

/** Below 32px the scribble keeps fewer, thicker strokes so a 20px mark still reads as the logo. */
const PEN: Record<
  Tier,
  { outline: number; passes: number; hatch: number; gap: number; tint: number }
> = {
  sm: { outline: 6.5, passes: 1, hatch: 6.5, gap: 8.5, tint: 0.55 },
  lg: { outline: 3.6, passes: 2, hatch: 3, gap: 7.5, tint: 0.22 },
};

/** A small seeded random, so every render draws the very same wobble. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

const fmt = (value: number) => String(Math.round(value * 10) / 10);

/** A smooth Catmull-Rom curve through the points, as path data. */
function curve(points: readonly Point[], closed: boolean): string {
  const count = points.length;
  if (count < 2) return "";
  const at = (index: number) =>
    closed ? points[(index + count) % count]! : points[Math.min(Math.max(index, 0), count - 1)]!;
  let d = `M${fmt(points[0]![0])} ${fmt(points[0]![1])}`;
  for (let index = 0; index < (closed ? count : count - 1); index += 1) {
    const [p0, p1, p2, p3] = [at(index - 1), at(index), at(index + 1), at(index + 2)];
    d += `C${fmt(p1[0] + (p2[0] - p0[0]) / 6)} ${fmt(p1[1] + (p2[1] - p0[1]) / 6)} ${fmt(
      p2[0] - (p3[0] - p1[0]) / 6,
    )} ${fmt(p2[1] - (p3[1] - p1[1]) / 6)} ${fmt(p2[0])} ${fmt(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Cuts each side into short steps so the wobble has points to move. */
function densify(points: readonly Point[], closed: boolean, step = 7): Point[] {
  const out: Point[] = [];
  const sides = closed ? points.length : points.length - 1;
  for (let index = 0; index < sides; index += 1) {
    const [ax, ay] = points[index]!;
    const [bx, by] = points[(index + 1) % points.length]!;
    const pieces = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let piece = 0; piece < pieces; piece += 1) {
      out.push([ax + ((bx - ax) * piece) / pieces, ay + ((by - ay) * piece) / pieces]);
    }
  }
  if (!closed) out.push(points.at(-1)!);
  return out;
}

/**
 * One pen pass around a shape: the points wobble a little and the line runs past its start,
 * the way a hand closes a loop it drew quickly.
 */
function sketch(points: readonly Point[], seed: number, wobble: number, closed = true): string {
  const random = seeded(seed);
  const dense = densify(points, closed).map(
    ([x, y]) => [x + random() * wobble, y + random() * wobble] as Point,
  );
  if (!closed) return curve(dense, false);
  const overshoot = Math.max(2, Math.round(dense.length * 0.12));
  return curve([...dense, ...dense.slice(0, overshoot)], false);
}

/** A back-and-forth scribble at an angle, wide enough to cover the box; clip it to color a shape in. */
function scribble(
  box: [x: number, y: number, w: number, h: number],
  angle: number,
  gap: number,
  seed: number,
) {
  const random = seeded(seed);
  const [x, y, w, h] = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const reach = Math.hypot(w, h) / 2 + gap;
  const cos = Math.cos((angle * Math.PI) / 180);
  const sin = Math.sin((angle * Math.PI) / 180);
  const points: Point[] = [];
  let side = -1;
  for (let v = -reach; v <= reach; v += gap / 2) {
    const u = side * (reach + random() * gap);
    const across = v + random() * gap * 0.3;
    points.push([cx + u * cos - across * sin, cy + u * sin + across * cos]);
    side = -side;
  }
  return points.map(([px, py], index) => `${index ? "L" : "M"}${fmt(px)} ${fmt(py)}`).join("");
}

function boxOf(points: readonly Point[]): [number, number, number, number] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

/** A shape colored in by hand: a pale wash, a scribble of the color over it, then its outline. */
function Colored({
  id,
  shape,
  color,
  tier,
  seed,
  angle,
}: {
  id: string;
  shape: readonly Point[];
  color: string;
  tier: Tier;
  seed: number;
  angle: number;
}) {
  const pen = PEN[tier];
  const area = curve(densify(shape, true, 12), true);
  return (
    <g>
      <clipPath id={id}>
        <path d={area} />
      </clipPath>
      <path d={area} fill={color} opacity={pen.tint} />
      <path
        d={scribble(boxOf(shape), angle, pen.gap, seed)}
        clipPath={`url(#${id})`}
        fill="none"
        stroke={color}
        strokeWidth={pen.hatch}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {tier === "lg" ? (
        // A second, looser pass across the first, as a hand fills a shape in.
        <path
          d={scribble(boxOf(shape), angle + 70, pen.gap * 2, seed + 101)}
          clipPath={`url(#${id})`}
          fill="none"
          stroke={color}
          strokeWidth={pen.hatch * 0.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.6}
        />
      ) : null}
      {Array.from({ length: pen.passes }, (_, pass) => (
        <path
          // Passes never reorder, so their index is a stable key.
          key={pass}
          d={sketch(shape, seed * 7 + pass, tier === "sm" ? 2 : 3)}
          fill="none"
          stroke={color}
          strokeWidth={pass ? pen.outline * 0.55 : pen.outline}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={pass ? 0.75 : 1}
        />
      ))}
    </g>
  );
}

/** A thick white pen line, for the parts of a logo drawn over its color. */
function Ink({
  points,
  tier,
  width,
  seed,
}: {
  points: readonly Point[];
  tier: Tier;
  width: number;
  seed: number;
}) {
  return (
    <path
      d={sketch(points, seed, tier === "sm" ? 1.2 : 2, false)}
      fill="none"
      stroke={PAPER}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

function ring(cx: number, cy: number, r: number, from = 0, to = 360, steps = 18): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = ((from + ((to - from) * index) / steps) * Math.PI) / 180;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as Point;
  });
}

const GMAIL_SHAPES: { color: string; angle: number; shape: Point[] }[] = [
  {
    color: GMAIL.blue,
    angle: 70,
    shape: [
      [8, 32],
      [8, 74],
      [12, 80],
      [26, 80],
      [26, 44],
    ],
  },
  {
    color: GMAIL.green,
    angle: 110,
    shape: [
      [92, 32],
      [92, 74],
      [88, 80],
      [74, 80],
      [74, 44],
    ],
  },
  {
    color: GMAIL.red,
    angle: 30,
    shape: [
      [8, 32],
      [9, 24],
      [16, 20],
      [23, 22],
      [50, 43],
      [74, 26],
      [74, 44],
      [50, 61],
      [26, 44],
    ],
  },
  {
    color: GMAIL.yellow,
    angle: -30,
    shape: [
      [74, 26],
      [81, 21],
      [88, 21],
      [92, 26],
      [92, 32],
      [74, 44],
    ],
  },
];

function GmailMark({ id, tier }: { id: string; tier: Tier }) {
  return GMAIL_SHAPES.map(({ color, angle, shape }, index) => (
    <Colored
      key={color}
      id={`${id}-${index}`}
      shape={shape}
      color={color}
      tier={tier}
      seed={11 + index}
      angle={angle}
    />
  ));
}

const LINKEDIN_SQUARE: Point[] = [
  [24, 10],
  [76, 10],
  [86, 13],
  [90, 24],
  [90, 76],
  [86, 87],
  [76, 90],
  [24, 90],
  [14, 87],
  [10, 76],
  [10, 24],
  [14, 13],
];

function LinkedinMark({ id, tier }: { id: string; tier: Tier }) {
  const stem = tier === "sm" ? 12 : 10;
  return (
    <>
      <Colored
        id={id}
        shape={LINKEDIN_SQUARE}
        color={LINKEDIN_BLUE}
        tier={tier}
        seed={23}
        angle={-35}
      />
      <Ink
        points={[
          [31, 31],
          [31.5, 31.5],
        ]}
        tier={tier}
        width={stem * 1.25}
        seed={31}
      />
      <Ink
        points={[
          [31, 46],
          [31, 75],
        ]}
        tier={tier}
        width={stem}
        seed={32}
      />
      <Ink
        points={[
          [49, 46],
          [49, 75],
        ]}
        tier={tier}
        width={stem}
        seed={33}
      />
      <Ink
        points={[
          [49, 58],
          [54, 49],
          [62, 45.5],
          [70, 48],
          [73, 56],
          [73, 75],
        ]}
        tier={tier}
        width={stem}
        seed={34}
      />
    </>
  );
}

/** The bubble: a circle with its tail drawn out at the lower left. */
const WHATSAPP_BUBBLE: Point[] = [...ring(52, 47, 38, 150, 480, 22), [10, 91]];

function WhatsappMark({ id, tier }: { id: string; tier: Tier }) {
  const width = tier === "sm" ? 11 : 9;
  return (
    <>
      <Colored
        id={id}
        shape={WHATSAPP_BUBBLE}
        color={WHATSAPP_GREEN}
        tier={tier}
        seed={41}
        angle={45}
      />
      <Ink
        points={[
          [36, 29],
          [33, 38],
          [36, 49],
          [43, 58],
          [53, 65],
          [63, 67],
          [71, 63],
        ]}
        tier={tier}
        width={width}
        seed={42}
      />
      <Ink
        points={[
          [33, 28],
          [41, 26],
          [45, 35],
          [40, 39],
        ]}
        tier={tier}
        width={width * 0.95}
        seed={43}
      />
      <Ink
        points={[
          [59, 60],
          [64, 55],
          [73, 60],
          [71, 68],
        ]}
        tier={tier}
        width={width * 0.95}
        seed={44}
      />
    </>
  );
}

const DRAW = { email: GmailMark, linkedin: LinkedinMark, whatsapp: WhatsappMark } satisfies Record<
  SequenceChannel,
  (props: { id: string; tier: Tier }) => ReactNode
>;

/**
 * The channel's own logo in its brand colors, drawn as a quick colored-in scribble like the bot
 * avatars, so a row reads by its logo before its name. Decorative: the name sits beside it.
 */
export function ChannelMark({
  channel,
  size = 20,
  className,
}: {
  channel: SequenceChannel;
  size?: number;
  className?: string;
}) {
  const id = `channel-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const Draw = DRAW[channel];
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-channel={channel}
      className={cn("shrink-0 overflow-visible select-none", className)}
      // Inline size so a parent's icon sizing cannot shrink it.
      style={{ width: size, height: size }}
    >
      <Draw id={id} tier={size >= 32 ? "lg" : "sm"} />
    </svg>
  );
}
