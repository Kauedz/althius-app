import {
  Colored,
  curve,
  densify,
  fmt,
  Ink,
  PAPER,
  PEN,
  type Point,
  roundedSquare,
  scribble,
  sketch,
  type Tier,
} from "./primitives";

type Rings = ReadonlyArray<ReadonlyArray<readonly [number, number]>>;

/**
 * A connector logo drawn in the same hand as the sequence channel marks (ChannelMark): each colored
 * region of the brand's official logo is colored in with a pale wash, a scribble of its color and a
 * quick pen outline; the white parts are laid over in thick white pen. The geometry is traced from the
 * official artwork (normalized to the 0–100 box), so the silhouette and colors stay the real brand's.
 */
export type ScribbleLayer =
  | {
      k: "color";
      /** Brand color, or "ink" for black parts that follow the theme foreground. */
      c: string;
      /** Optional gradient stops [offset 0–1, color]; drawn along the hatch angle. */
      g?: ReadonlyArray<readonly [number, string]>;
      rings: Rings;
      /** Hatch angle in degrees. */
      a: number;
    }
  | { k: "paper"; rings: Rings; a: number }
  | {
      /** One simple shape colored in exactly as ChannelMark's Colored does. */
      k: "shape";
      pts: ReadonlyArray<readonly [number, number]>;
      c: string;
      a: number;
      seed: number;
    }
  | {
      k: "line";
      /** An open pen stroke (e.g. the "in" of LinkedIn), as in ChannelMark's Ink. */
      pts: ReadonlyArray<readonly [number, number]>;
      w: number;
      /** Stroke width at small sizes, when it differs. */
      ws?: number;
      c?: string;
      seed: number;
    };

export type ScribbleSpec = {
  layers: readonly ScribbleLayer[];
  /** Dark-colored logos (e.g. BuiltWith's green) sit on a hand-drawn white card in dark mode. */
  darkBack?: boolean;
};

function boxOfRings(rings: Rings) {
  let x0 = 100;
  let y0 = 100;
  let x1 = 0;
  let y1 = 0;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)] as [number, number, number, number];
}

const ringArea = (ring: readonly Point[]) => curve(densify(ring, true, 12), true);

function ColorLayer({
  id,
  layer,
  tier,
  seed,
}: {
  id: string;
  layer: Extract<ScribbleLayer, { k: "color" }>;
  tier: Tier;
  seed: number;
}) {
  const pen = PEN[tier];
  const rings = layer.rings as ReadonlyArray<readonly Point[]>;
  const box = boxOfRings(layer.rings);
  const area = rings.map(ringArea).join("");
  // Thin parts (a wordmark, a stem) get a lighter pen so a 24px mark does not blot.
  const minSide = Math.min(box[2], box[3]);
  const outline = Math.min(pen.outline, Math.max(1.2, minSide * (tier === "sm" ? 0.16 : 0.12)));
  const hatch = Math.min(pen.hatch, Math.max(1.4, minSide * 0.2));
  let color = layer.c === "ink" ? "currentColor" : layer.c;
  let defs = null;
  if (layer.g && layer.g.length > 1) {
    const [x, y, w, h] = box;
    const rad = (layer.a * Math.PI) / 180;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r = Math.hypot(w, h) / 2;
    defs = (
      <linearGradient
        id={`${id}-g`}
        gradientUnits="userSpaceOnUse"
        x1={fmt(cx - Math.cos(rad + Math.PI / 2) * r)}
        y1={fmt(cy + Math.sin(rad + Math.PI / 2) * r)}
        x2={fmt(cx + Math.cos(rad + Math.PI / 2) * r)}
        y2={fmt(cy - Math.sin(rad + Math.PI / 2) * r)}
      >
        {layer.g.map(([offset, stop]) => (
          <stop key={`${offset}-${stop}`} offset={offset} stopColor={stop} />
        ))}
      </linearGradient>
    );
    color = `url(#${id}-g)`;
  }
  return (
    <g>
      {defs}
      <clipPath id={id}>
        <path d={area} clipRule="evenodd" fillRule="evenodd" />
      </clipPath>
      <path d={area} fill={color} fillRule="evenodd" opacity={pen.tint} />
      <path
        d={scribble(box, layer.a, Math.max(hatch * 1.2, pen.gap * Math.min(1, minSide / 30)), seed)}
        clipPath={`url(#${id})`}
        fill="none"
        stroke={color}
        strokeWidth={hatch}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {tier === "lg" ? (
        <path
          d={scribble(box, layer.a + 70, pen.gap * 2, seed + 101)}
          clipPath={`url(#${id})`}
          fill="none"
          stroke={color}
          strokeWidth={hatch * 0.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.6}
        />
      ) : null}
      {rings.map((ring, index) => {
        // Each contour (a counter, a hole, a dot) gets a pen no heavier than its own size allows.
        const [, , rw, rh] = boxOfRings([ring]);
        const width = Math.min(
          outline,
          Math.max(0.7, Math.min(rw, rh) * (tier === "sm" ? 0.16 : 0.12)),
        );
        return Array.from({ length: pen.passes }, (_, pass) => (
          <path
            // Rings and passes never reorder, so their indexes are stable keys.
            key={`${index}-${pass}`}
            d={sketch(ring, seed * 7 + index * 13 + pass, tier === "sm" ? 1.2 : 2)}
            fill="none"
            stroke={color}
            strokeWidth={pass ? width * 0.55 : width}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={pass ? 0.75 : 1}
          />
        ));
      })}
    </g>
  );
}

/** White parts drawn over the color in thick white pen, like the "in" or the handset in ChannelMark. */
function PaperLayer({
  layer,
  tier,
  seed,
}: {
  layer: Extract<ScribbleLayer, { k: "paper" }>;
  tier: Tier;
  seed: number;
}) {
  const rings = layer.rings as ReadonlyArray<readonly Point[]>;
  const box = boxOfRings(layer.rings);
  const minSide = Math.min(box[2], box[3]);
  const outline = Math.min(tier === "sm" ? 3 : 2.4, Math.max(0.8, minSide * 0.12));
  return (
    <g>
      <path d={rings.map(ringArea).join("")} fill={PAPER} fillRule="evenodd" />
      {rings.map((ring, index) => (
        <path
          key={index}
          d={sketch(ring, seed * 5 + index * 11, tier === "sm" ? 0.8 : 1.4)}
          fill="none"
          stroke={PAPER}
          strokeWidth={Math.min(
            outline,
            Math.max(0.6, Math.min(...boxOfRings([ring]).slice(2)) * 0.12),
          )}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

export function ConnectorScribble({
  id,
  spec,
  tier,
}: {
  id: string;
  spec: ScribbleSpec;
  tier: Tier;
}) {
  return (
    <>
      {spec.darkBack ? (
        <g className="hidden dark:block">
          <path d={curve(densify(roundedSquare(2, 18), true, 12), true)} fill={PAPER} />
          <path
            d={sketch(roundedSquare(2, 18), 97, tier === "sm" ? 1.2 : 2)}
            fill="none"
            stroke={PAPER}
            strokeWidth={tier === "sm" ? 3 : 2}
            strokeLinecap="round"
          />
        </g>
      ) : null}
      {spec.layers.map((layer, index) => {
        const seed = 11 + index * 17;
        const key = `${id}-${index}`;
        if (layer.k === "color") {
          return <ColorLayer key={key} id={key} layer={layer} tier={tier} seed={seed} />;
        }
        if (layer.k === "paper")
          return <PaperLayer key={key} layer={layer} tier={tier} seed={seed} />;
        if (layer.k === "shape") {
          return (
            <Colored
              key={key}
              id={key}
              shape={layer.pts as readonly Point[]}
              color={layer.c}
              tier={tier}
              seed={layer.seed}
              angle={layer.a}
            />
          );
        }
        return (
          <Ink
            key={key}
            points={layer.pts as readonly Point[]}
            tier={tier}
            width={tier === "sm" ? (layer.ws ?? layer.w) : layer.w}
            seed={layer.seed}
            color={layer.c === "ink" ? "currentColor" : (layer.c ?? PAPER)}
          />
        );
      })}
    </>
  );
}
