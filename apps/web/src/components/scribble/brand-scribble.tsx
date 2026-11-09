import type { ConnectorLogo } from "./connector-logos";

/**
 * A brand's official artwork drawn as a light pencil scribble.
 *
 * The logo itself is never redrawn: its official SVG (or official raster) is rendered as-is, and the
 * hand-drawn feel comes from one SVG filter on top of it — a slightly wobbly edge, a pencil outline in
 * a darker shade of the logo's own colors, and (at 40px and up) faint diagonal hatching. The effect is
 * scaled to the rendered size so 16–24px marks stay pixel-recognizable.
 */
type Pen = { wobble: number; ring: number; hatch: boolean; freq: number };

const PENS: Record<"lg" | "md" | "sm", Pen> = {
  lg: { wobble: 0.8, ring: 1.1, hatch: true, freq: 0.045 },
  md: { wobble: 0.5, ring: 0.85, hatch: false, freq: 0.06 },
  sm: { wobble: 0.35, ring: 0.7, hatch: false, freq: 0.06 },
};

function penFor(size: number): Pen {
  return size >= 40 ? PENS.lg : size >= 24 ? PENS.md : PENS.sm;
}

function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 997) + 1;
}

const n = (value: number) => String(Math.round(value * 100) / 100);

function ScribbleFilter({ id, size, seed }: { id: string; size: number; seed: number }) {
  const pen = penFor(size);
  const unit = 100 / size; // viewBox units per CSS pixel
  const ring = pen.ring * unit;
  return (
    <filter
      id={id}
      x="-12%"
      y="-12%"
      width="124%"
      height="124%"
      colorInterpolationFilters="sRGB"
    >
      <feTurbulence type="fractalNoise" baseFrequency={pen.freq} numOctaves={2} seed={seed} result="n" />
      <feDisplacementMap
        in="SourceGraphic"
        in2="n"
        scale={n(pen.wobble * unit)}
        xChannelSelector="R"
        yChannelSelector="G"
        result="w"
      />
      <feMorphology in="w" operator="dilate" radius={n(ring * 0.6)} result="d" />
      <feTurbulence type="fractalNoise" baseFrequency={0.09} numOctaves={1} seed={seed + 7} result="n2" />
      <feDisplacementMap
        in="d"
        in2="n2"
        scale={n(ring * 1.3)}
        xChannelSelector="G"
        yChannelSelector="R"
        result="d2"
      />
      <feMorphology in="w" operator="erode" radius={n(ring * 0.35)} result="e" />
      <feComposite in="d2" in2="e" operator="out" result="ringA" />
      <feGaussianBlur in="w" stdDeviation={n(ring * 0.8)} result="b" />
      <feComponentTransfer in="b" result="ink">
        <feFuncR type="linear" slope={0.62} />
        <feFuncG type="linear" slope={0.62} />
        <feFuncB type="linear" slope={0.62} />
        <feFuncA type="discrete" tableValues="0 1 1 1 1 1" />
      </feComponentTransfer>
      <feComposite in="ink" in2="ringA" operator="in" result="ring" />
      {pen.hatch ? (
        <>
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.9 0.035"
            numOctaves={1}
            seed={seed + 3}
            result="hn"
          />
          <feColorMatrix
            in="hn"
            type="matrix"
            values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.2 0 0 0 -1.22"
            result="hs"
          />
          <feComposite in="hs" in2="e" operator="in" result="hatch" />
        </>
      ) : null}
      <feMerge>
        <feMergeNode in="w" />
        {pen.hatch ? <feMergeNode in="hatch" /> : null}
        <feMergeNode in="ring" />
      </feMerge>
    </filter>
  );
}

/**
 * Renders inside a `viewBox="0 0 100 100"` svg. `id` must be unique on the page (useId-based);
 * `seedKey` keeps the wobble identical on every render of the same brand.
 */
export function BrandScribble({
  id,
  logo,
  size,
  seedKey,
}: {
  id: string;
  logo: ConnectorLogo;
  size: number;
  seedKey: string;
}) {
  const [vx, vy, vw, vh] = logo.viewBox;
  const filterId = `${id}-pencil`;
  // Ids inside the official artwork (gradients, clip paths) are namespaced per instance.
  const body = logo.body.replaceAll("__ID__", `${id}-`);
  return (
    <>
      <defs>
        <ScribbleFilter id={filterId} size={size} seed={seedOf(seedKey)} />
      </defs>
      {/* Rotated so the hatch streaks run diagonally, like pencil strokes; the art is rotated back. */}
      <g transform="rotate(-32 50 50)" filter={`url(#${filterId})`}>
        <g transform="rotate(32 50 50)">
          {logo.darkTile ? (
            <rect className="hidden dark:block" x={1} y={1} width={98} height={98} rx={22} fill="#FFFFFF" />
          ) : null}
          {logo.darkRing ? (
            <rect
              className="hidden dark:block"
              x={3}
              y={3}
              width={94}
              height={94}
              rx={20}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity={0.6}
              strokeWidth={n((1.1 * 100) / size)}
            />
          ) : null}
          <svg
            x={4}
            y={4}
            width={92}
            height={92}
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            preserveAspectRatio="xMidYMid meet"
            overflow="visible"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: static, build-time sanitized brand SVG from our own bundle, never user input.
            dangerouslySetInnerHTML={{ __html: body }}
          />
        </g>
      </g>
    </>
  );
}
