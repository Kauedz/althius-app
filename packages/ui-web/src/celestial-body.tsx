import type { CelestialBodyKey } from "@althius/core";
import { contrastRatio, DEFAULT_BOT_AVATAR_COLOR } from "@althius/core";
import { webDarkTokens, webLightTokens } from "@althius/ui-tokens";
import { useId } from "react";
import type { DrawingTier, Stroke } from "./celestial-body-drawings.js";
import { CELESTIAL_DRAWINGS } from "./celestial-body-drawings.js";
import { cn } from "./lib/utils.js";
import "./celestial-body.css";

const CENTER = 50;

/** Each planet's radius, whether its detail is cut to the outline, and where its dot sits. */
const FRAMES: Record<
  CelestialBodyKey,
  { r: number; clip: boolean; dot: [x: number, y: number, r: number] }
> = {
  earth: { r: 33, clip: true, dot: [0.14, -0.06, 0.1] },
  ringed: { r: 22, clip: false, dot: [0.3, -0.4, 0.09] },
  crater: { r: 31, clip: true, dot: [0.26, 0.24, 0.05] },
  loops: { r: 34, clip: true, dot: [0, -0.27, 0.14] },
  pebble: { r: 29, clip: true, dot: [-0.05, -0.35, 0.1] },
  marbled: { r: 32, clip: true, dot: [0.47, -0.5, 0.125] },
  pocked: { r: 33, clip: true, dot: [0.03, -0.07, 0.05] },
  swirl: { r: 32, clip: true, dot: [-0.03, -0.03, 0.05] },
};

/**
 * Every planet is scaled to the same footprint, so a list of bots reads as one set: the disc
 * fills a radius of 34 of the 100 box, and the ringed planet fits its ring inside 7..93.
 */
const FOOTPRINT_RADIUS = 34;
const RINGED_SCALE = 0.92;

function fitFor(body: CelestialBodyKey): string {
  const scale = body === "ringed" ? RINGED_SCALE : FOOTPRINT_RADIUS / FRAMES[body].r;
  return `translate(${CENTER} ${CENTER}) scale(${Math.round(scale * 1000) / 1000}) translate(${-CENTER} ${-CENTER})`;
}

/** The dot never shrinks below this, so it still reads at 20px. */
const MIN_DOT: Record<DrawingTier, number> = { lg: 3, md: 4, sm: 5.6 };
const RING_WIDTH: Record<DrawingTier, number> = { lg: 0.9, md: 1.4, sm: 2 };

function tierFor(size: number): DrawingTier {
  return size >= 64 ? "lg" : size >= 32 ? "md" : "sm";
}

const SURFACES = [webLightTokens, webDarkTokens].flatMap((theme) => [
  theme.background,
  theme.card,
  theme.popover,
]);

/** Pale bot colors (white, yellow) get an ink ring so the dot never melts into a light surface. */
export function celestialDotNeedsRing(color: string): boolean {
  return Math.min(...SURFACES.map((surface) => contrastRatio(color, surface))) < 2;
}

const fmt = (value: number) => String(Math.round(value * 10) / 10);

const paths = new Map<string, string>();

/** A smooth Catmull-Rom curve through a stroke's points, as path data. */
export function strokePath(encoded: string): string {
  let d = paths.get(encoded);
  if (d === undefined) {
    d = smooth(encoded);
    paths.set(encoded, d);
  }
  return d;
}

function smooth(encoded: string): string {
  const closed = encoded.endsWith("z");
  const numbers = (closed ? encoded.slice(0, -1) : encoded).match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const points: [number, number][] = [];
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    const dx = Number(numbers[index]);
    const dy = Number(numbers[index + 1]);
    const last = points.at(-1);
    points.push(last ? [last[0] + dx, last[1] + dy] : [dx, dy]);
  }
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

function Strokes({ strokes }: { strokes: readonly Stroke[] }) {
  return strokes.map(([points, width, opacity], index) => (
    // Strokes never reorder, so their index is a stable key.
    <path key={index} d={strokePath(points)} strokeWidth={width} opacity={opacity} />
  ));
}

/**
 * A bot avatar drawn as a hand-scribbled planet: ink in the foreground color and one dot in
 * the bot's color (the brand red for the default color), which pulses while the bot works.
 */
export function CelestialBody({
  body,
  color,
  size,
  working = false,
  motion = true,
  className,
}: {
  body: CelestialBodyKey;
  color: string;
  size: number;
  working?: boolean;
  motion?: boolean;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tier = tierFor(size);
  const drawing = CELESTIAL_DRAWINGS[body][tier];
  const { r, clip, dot } = FRAMES[body];
  const isDefault = color.toLowerCase() === DEFAULT_BOT_AVATAR_COLOR.toLowerCase();
  const ringed = !isDefault && celestialDotNeedsRing(color);
  const dotX = CENTER + dot[0] * r;
  const dotY = CENTER + dot[1] * r;
  const dotR = Math.max(dot[2] * r, MIN_DOT[tier]);
  const dotFill = isDefault ? "var(--primary)" : color;
  const canMove = motion && size >= 24;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn(
        "althius-celestial shrink-0 overflow-visible text-foreground select-none",
        className,
      )}
      data-body={body}
      data-working={working}
      data-motion={canMove}
      // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
      style={{ width: size, height: size }}
    >
      <defs>
        {drawing.back ? (
          <clipPath id={`behind-${id}`}>
            <path
              clipRule="evenodd"
              d={`M0 0H100V100H0ZM${CENTER - r} ${CENTER}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`}
            />
          </clipPath>
        ) : null}
        {clip ? (
          <clipPath id={`inside-${id}`}>
            <circle cx={CENTER} cy={CENTER} r={r * 0.97} />
          </clipPath>
        ) : null}
        {drawing.hatch ? (
          <clipPath id={`land-${id}`}>
            <path d={strokePath(drawing.hatch.clip)} />
          </clipPath>
        ) : null}
      </defs>
      <g className="althius-celestial-body">
        <g transform={fitFor(body)}>
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            {drawing.back ? (
              <g clipPath={`url(#behind-${id})`}>
                <Strokes strokes={drawing.back} />
              </g>
            ) : null}
            <g clipPath={clip ? `url(#inside-${id})` : undefined}>
              <Strokes strokes={drawing.inner} />
              {drawing.hatch ? (
                <g clipPath={`url(#land-${id})`}>
                  <Strokes strokes={drawing.hatch.strokes} />
                </g>
              ) : null}
            </g>
            <Strokes strokes={drawing.outline} />
          </g>
          {working ? (
            <circle
              className="althius-dot-halo"
              cx={dotX}
              cy={dotY}
              r={dotR * 1.9}
              fill={dotFill}
            />
          ) : null}
          <circle
            className="althius-dot"
            cx={dotX}
            cy={dotY}
            r={dotR}
            fill={dotFill}
            stroke={ringed ? "currentColor" : "none"}
            strokeWidth={ringed ? RING_WIDTH[tier] : undefined}
          />
        </g>
      </g>
    </svg>
  );
}
