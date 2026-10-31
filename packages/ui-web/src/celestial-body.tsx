import type { CelestialBodyKey } from "@rakazo/core";
import { contrastRatio, logoAvatarPaint } from "@rakazo/core";
import { botEyeColor, tokens } from "@rakazo/ui-tokens";
import { useId } from "react";
import { cn } from "./lib/utils.js";
import "./celestial-body.css";

type Paint = ReturnType<typeof logoAvatarPaint>;

/** The eye ink every bot color reads against, as the logo avatar picks it. */
export function celestialEyeInk(color: string): string {
  return contrastRatio(color, botEyeColor) >= 3.5 ? botEyeColor : tokens.foreground;
}

/** Where each body's face sits in the 100x100 box, and how big it is drawn. */
const FACES: Record<CelestialBodyKey, { x: number; y: number; gap: number; scale: number }> = {
  sun: { x: 50, y: 48, gap: 10, scale: 1 },
  moon: { x: 50, y: 48, gap: 10, scale: 1 },
  ocean: { x: 50, y: 48, gap: 10, scale: 1 },
  ringed: { x: 50, y: 48, gap: 8.5, scale: 0.88 },
  striped: { x: 50, y: 48, gap: 10, scale: 1 },
  ice: { x: 50, y: 51, gap: 10, scale: 1 },
  comet: { x: 64, y: 58, gap: 8, scale: 0.82 },
  star: { x: 50, y: 53, gap: 8.5, scale: 0.88 },
};

const BODY = { cx: 50, cy: 48, r: 34 } as const;
const STAR =
  "M50 14L59.99 36.25L84.24 38.88L66.17 55.25L71.16 79.12L50 67L28.84 79.12L33.83 55.25L15.76 38.88L40.01 36.25Z";

/** The gradient every body is filled with, so one color reads as soft clay. */
/** Bodies whose details are cut to the planet's outline. */
const CLIPPED: readonly CelestialBodyKey[] = ["ocean", "striped", "ice"];

function Surfaces({ id, paint, body }: { id: string; paint: Paint; body: CelestialBodyKey }) {
  return (
    <defs>
      <radialGradient id={`fill-${id}`} cx="0.38" cy="0.3" r="0.8">
        <stop offset="0" stopColor={paint.light} />
        <stop offset="0.5" stopColor={paint.base} />
        <stop offset="1" stopColor={paint.shadow} />
      </radialGradient>
      {CLIPPED.includes(body) ? (
        <clipPath id={`clip-${id}`}>
          <circle {...BODY} />
        </clipPath>
      ) : null}
      {body === "comet" ? (
        <linearGradient
          id={`tail-${id}`}
          gradientUnits="userSpaceOnUse"
          x1="10"
          y1="12"
          x2="64"
          y2="58"
        >
          <stop offset="0" stopColor={paint.base} stopOpacity="0" />
          <stop offset="1" stopColor={paint.light} stopOpacity="0.95" />
        </linearGradient>
      ) : null}
    </defs>
  );
}

function Planet({ id, r = BODY.r }: { id: string; r?: number }) {
  return <circle cx={BODY.cx} cy={BODY.cy} r={r} fill={`url(#fill-${id})`} />;
}

function Shape({ body, id, paint }: { body: CelestialBodyKey; id: string; paint: Paint }) {
  switch (body) {
    case "sun":
      return (
        <>
          <g transform={`translate(${BODY.cx} ${BODY.cy})`} fill={paint.light}>
            {Array.from({ length: 12 }, (_, index) => (
              <rect
                key={index}
                x="-3"
                y="-46"
                width="6"
                height="10"
                rx="3"
                transform={`rotate(${index * 30})`}
              />
            ))}
          </g>
          <Planet id={id} r={32} />
        </>
      );
    case "moon":
      return (
        <>
          <Planet id={id} />
          <g fill={paint.shadow} opacity="0.5">
            <ellipse cx="34" cy="34" rx="6" ry="5" />
            <ellipse cx="66" cy="58" rx="7" ry="6" />
            <ellipse cx="42" cy="68" rx="4" ry="3.4" />
            <ellipse cx="70" cy="32" rx="3.4" ry="3" />
          </g>
        </>
      );
    case "ocean":
      return (
        <>
          <Planet id={id} />
          <g clipPath={`url(#clip-${id})`} fill={paint.deep} opacity="0.55">
            <path d="M26 36c7-8 17-5 19 3s-3 12-10 12-14-3-9-15z" />
            <path d="M58 54c6-4 14 0 14 7s-7 10-13 7-5-11-1-14z" />
            <path d="M52 22c5-3 11-1 11 3s-5 5-9 4-4-5-2-7z" />
          </g>
        </>
      );
    case "ringed":
      return (
        <>
          <g transform={`rotate(-20 ${BODY.cx} ${BODY.cy})`}>
            <ellipse
              cx={BODY.cx}
              cy={BODY.cy}
              rx="44"
              ry="12"
              fill="none"
              stroke={paint.light}
              strokeWidth="5"
            />
          </g>
          <Planet id={id} r={26} />
          <g transform={`rotate(-20 ${BODY.cx} ${BODY.cy})`}>
            <path
              d="M6 48a44 12 0 0 0 88 0"
              fill="none"
              stroke={paint.light}
              strokeWidth="5"
              strokeLinecap="round"
            />
          </g>
        </>
      );
    case "striped":
      return (
        <>
          <Planet id={id} />
          <g clipPath={`url(#clip-${id})`}>
            <path d="M14 33q36 9 72 0v9q-36 9-72 0z" fill={paint.shadow} opacity="0.62" />
            <path d="M14 51q36 9 72 0v8q-36 9-72 0z" fill={paint.light} opacity="0.55" />
            <path d="M14 67q36 9 72 0v8q-36 9-72 0z" fill={paint.shadow} opacity="0.62" />
          </g>
        </>
      );
    case "ice":
      return (
        <>
          <Planet id={id} />
          <g clipPath={`url(#clip-${id})`}>
            <path
              d="M14 38c6-16 66-16 72 0-8-6-13 3-20-1s-14 5-22 1-14 3-20-1z"
              fill="white"
              opacity="0.62"
            />
          </g>
          <g fill="white" opacity="0.9">
            <path d="M74 66l1.6 3.6L79 71l-3.4 1.4L74 76l-1.6-3.6L69 71l3.4-1.4z" />
            <path d="M24 64l1.1 2.5L27.6 67.6l-2.5 1.1L24 71.2l-1.1-2.5-2.5-1.1 2.5-1.1z" />
          </g>
        </>
      );
    case "comet":
      return (
        <>
          <path d="M10 12L49.7 74.7A22 22 0 0 0 78.3 41.3Z" fill={`url(#tail-${id})`} />
          <circle cx="64" cy="58" r="22" fill={`url(#fill-${id})`} />
        </>
      );
    case "star":
      return (
        <path
          d={STAR}
          fill={`url(#fill-${id})`}
          stroke={`url(#fill-${id})`}
          strokeWidth="8"
          strokeLinejoin="round"
        />
      );
  }
}

/** A bot avatar drawn as a planet, moon, sun, comet or star: soft clay, two eyes, one color. */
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
  const paint = logoAvatarPaint(color);
  const ink = celestialEyeInk(color);
  const face = FACES[body];
  const canMove = motion && size >= 24;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("althius-celestial shrink-0 overflow-visible select-none", className)}
      data-body={body}
      data-working={working}
      data-motion={canMove}
      // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
      style={{
        width: size,
        height: size,
        ...(working ? { filter: `drop-shadow(0 0 ${Math.round(size * 0.16)}px ${color})` } : {}),
      }}
    >
      <Surfaces id={id} paint={paint} body={body} />
      <ellipse cx="50" cy="91" rx="24" ry="4" fill={paint.contact} opacity="0.32" />
      <g className="althius-celestial-body">
        <Shape body={body} id={id} paint={paint} />
        <ellipse
          cx="38"
          cy="33"
          rx="10"
          ry="5.5"
          fill="white"
          opacity="0.26"
          transform="rotate(-28 38 33)"
        />
        {[-1, 1].map((side) => {
          const x = face.x + side * face.gap;
          return (
            <g key={side}>
              <ellipse
                className="celestial-eye"
                cx={x}
                cy={face.y}
                rx={4.3 * face.scale}
                ry={6.1 * face.scale}
                fill={ink}
              />
              <circle
                cx={x + 1.4 * face.scale}
                cy={face.y - 2.4 * face.scale}
                r={1.3 * face.scale}
                fill="white"
                opacity="0.85"
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}
