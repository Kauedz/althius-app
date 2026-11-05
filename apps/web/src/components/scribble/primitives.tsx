/**
 * Third-party brand colors stay with the marks that use them: they are other companies'
 * marks, not the product's palette, so they do not belong among the semantic tokens.
 */
/** The logos' own white (the "in", the handset), not the theme's foreground: it sits on the brand color. */
export const PAPER = "#FFFFFF";

export type Point = readonly [x: number, y: number];
export type Tier = "sm" | "lg";

/** Below 32px the scribble keeps fewer, thicker strokes so a 20px mark still reads as the logo. */
export const PEN: Record<
  Tier,
  { outline: number; passes: number; hatch: number; gap: number; tint: number }
> = {
  sm: { outline: 6.5, passes: 1, hatch: 6.5, gap: 8.5, tint: 0.55 },
  lg: { outline: 3.6, passes: 2, hatch: 3, gap: 7.5, tint: 0.22 },
};

/** A small seeded random, so every render draws the very same wobble. */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

export const fmt = (value: number) => String(Math.round(value * 10) / 10);

/** A smooth Catmull-Rom curve through the points, as path data. */
export function curve(points: readonly Point[], closed: boolean): string {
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
export function densify(points: readonly Point[], closed: boolean, step = 7): Point[] {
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
export function sketch(
  points: readonly Point[],
  seed: number,
  wobble: number,
  closed = true,
): string {
  const random = seeded(seed);
  const dense = densify(points, closed).map(
    ([x, y]) => [x + random() * wobble, y + random() * wobble] as Point,
  );
  if (!closed) return curve(dense, false);
  const overshoot = Math.max(2, Math.round(dense.length * 0.12));
  return curve([...dense, ...dense.slice(0, overshoot)], false);
}

/** A back-and-forth scribble at an angle, wide enough to cover the box; clip it to color a shape in. */
export function scribble(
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

export function boxOf(points: readonly Point[]): [number, number, number, number] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

/** A shape colored in by hand: a pale wash, a scribble of the color over it, then its outline. */
export function Colored({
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
export function Ink({
  points,
  tier,
  width,
  seed,
  color = PAPER,
}: {
  points: readonly Point[];
  tier: Tier;
  width: number;
  seed: number;
  color?: string;
}) {
  return (
    <path
      d={sketch(points, seed, tier === "sm" ? 1.2 : 2, false)}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function ring(cx: number, cy: number, r: number, from = 0, to = 360, steps = 18): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = ((from + ((to - from) * index) / steps) * Math.PI) / 180;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as Point;
  });
}

/** Rounded square used by many app tiles. */
export function roundedSquare(pad = 10, round = 14): Point[] {
  const a = pad;
  const b = 100 - pad;
  const r = round;
  return [
    [a + r, a],
    [b - r, a],
    [b, a + r],
    [b, b - r],
    [b - r, b],
    [a + r, b],
    [a, b - r],
    [a, a + r],
  ];
}

export function tierForSize(size: number): Tier {
  return size >= 32 ? "lg" : "sm";
}
