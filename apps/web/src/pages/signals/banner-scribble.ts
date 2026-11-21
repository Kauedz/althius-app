/**
 * The banner's crayon scribble, drawn in code at the size of the screen so it stays sharp at any width. A drawing is
 * a small grid of colours (where the black, the pink and the orange sit) and a pen that goes over it in tight
 * slanted loops, taking the colour under it. It is framed like a cover image held to the right.
 */

/** The colour layout of a drawing: `cols` by `rows` colours, row by row, as six hex digits each. */
export type ScribbleMap = { cols: number; rows: number; hex: string };

/** The drawings were made at this size; strokes are measured in it and scaled with the frame. */
const IMAGE_W = 920;
const IMAGE_H = 408;
/** Slant of the strokes, in degrees (negative rises to the right). */
const ANGLE = -28;
/** Half the length of a stroke, how far the pen moves on between strokes, and how wide its loops turn. */
const REACH = 22;
const ADVANCE = 3.4;
const LOOP = 4.5;
const STEPS = 8;

type Rgb = [number, number, number];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0 below `from`, 1 above `to`, eased between. */
function ramp(from: number, to: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function parse(map: ScribbleMap): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(map.cols * map.rows * 4);
  for (let i = 0; i < map.cols * map.rows; i += 1) {
    for (let c = 0; c < 3; c += 1)
      pixels[i * 4 + c] = Number.parseInt(map.hex.slice(i * 6 + c * 2, i * 6 + c * 2 + 2), 16);
    pixels[i * 4 + 3] = 255;
  }
  return pixels;
}

/** The colour of the drawing at (x, y) in drawing units, blended between the cells around it. */
function sampler(map: ScribbleMap, pixels: Uint8ClampedArray<ArrayBuffer>) {
  const at = (cx: number, cy: number, c: number) => {
    const x = Math.min(map.cols - 1, Math.max(0, cx));
    const y = Math.min(map.rows - 1, Math.max(0, cy));
    return pixels[(y * map.cols + x) * 4 + c] ?? 0;
  };
  return (x: number, y: number): Rgb => {
    const gx = (x / IMAGE_W) * map.cols - 0.5;
    const gy = (y / IMAGE_H) * map.rows - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const out: Rgb = [0, 0, 0];
    for (let c = 0; c < 3; c += 1) {
      const top = at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx;
      const bottom = at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx;
      out[c] = top * (1 - fy) + bottom * fy;
    }
    return out;
  };
}

/**
 * Draws `map` on `ctx`, which is `width` by `height` (CSS pixels; the caller scales for the device), covering it and
 * held to the right like `object-fit: cover; object-position: right`. The same seed draws the same strokes at every
 * size.
 */
export function drawBannerScribble(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  map: ScribbleMap,
  seed: number,
) {
  const scale = Math.max(width / IMAGE_W, height / IMAGE_H);
  const left = width - IMAGE_W * scale;
  const top = (height - IMAGE_H * scale) / 2;
  // What of the drawing shows, in drawing units, with room for a stroke that starts just outside.
  const margin = REACH * 2;
  const view = {
    left: -left / scale - margin,
    right: (width - left) / scale + margin,
    top: -top / scale - margin,
    bottom: (height - top) / scale + margin,
  };

  const pixels = parse(map);
  const colorAt = sampler(map, pixels);
  ctx.save();
  ctx.translate(left, top);
  ctx.scale(scale, scale);

  // The ground is the grid itself, smoothed, so no gap between strokes shows a colour the drawing does not have.
  if (typeof document !== "undefined") {
    const ground = document.createElement("canvas");
    ground.width = map.cols;
    ground.height = map.rows;
    ground.getContext("2d")?.putImageData(new ImageData(pixels, map.cols, map.rows), 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(ground, 0, 0, IMAGE_W, IMAGE_H);
  }

  const random = mulberry32(seed);
  const theta = (ANGLE * Math.PI) / 180;
  const along: readonly [number, number] = [Math.cos(theta), Math.sin(theta)];
  const across: readonly [number, number] = [-along[1], along[0]];
  const span = Math.hypot(IMAGE_W, IMAGE_H) / 2 + REACH;
  const cx = IMAGE_W / 2;
  const cy = IMAGE_H / 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Each band is the pen going up and down the slant while it moves across: one stroke per swing, a loop at the top.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let band = -span; band < span; band += REACH * 0.85 * (0.8 + random() * 0.4)) {
      let phase = pass * Math.PI * 0.5 + random() * Math.PI;
      let shift = -span;
      while (shift < span) {
        const reach = REACH * (0.7 + random() * 0.6);
        // Where this swing sits on the slant wanders, so the ends of the strokes never line up.
        const middle = band + (random() - 0.5) * REACH * 1.2;
        const advance = ADVANCE * (0.8 + random() * 0.4);
        const tone = 0.78 + random() * 0.42;
        const pick = random();
        const grain = random();
        const lineWidth = 1.9 + random() * 0.9;
        const points: [number, number][] = [];
        for (let step = 0; step <= STEPS; step += 1) {
          const angle = phase + (step / STEPS) * Math.PI;
          const offset = shift + (advance * step) / STEPS + LOOP * Math.cos(angle);
          const lift = middle + reach * Math.sin(angle - Math.PI / 2);
          points.push([
            cx + along[0] * lift + across[0] * offset,
            cy + along[1] * lift + across[1] * offset,
          ]);
        }
        phase += Math.PI;
        shift += advance;
        const [mx, my] = points[Math.floor(pick * STEPS)] ?? [cx, cy];
        if (mx < view.left || mx > view.right || my < view.top || my > view.bottom) continue;

        const [r, g, b] = colorAt(mx, my);
        const light = Math.max(r, g, b, 1);
        // A crayon is either the colour or the black: the grid's soft edge only decides how likely each one is, so
        // the edge comes out ragged, stroke by stroke, as in the drawing.
        const colored = pick < ramp(45, 140, light);
        const gloss = !colored && grain < 0.08;
        let color: string;
        if (colored) {
          const boost = (light > 120 ? Math.min(255, light * 1.3) / light : 1) * tone;
          color = `rgb(${Math.min(255, r * boost)},${Math.min(255, g * boost)},${Math.min(255, b * boost)})`;
        } else if (gloss) {
          // In the black the crayon catches the light now and then: a pale grey or plum streak.
          color = `rgba(${90 + grain * 600},${80 + grain * 400},${96 + grain * 600},0.3)`;
        } else {
          // Black is never flat: each pass is a slightly different grey, with a little of the colour under it.
          const grey = 4 + grain * 22;
          const tint = 0.3 * tone;
          color = `rgb(${grey + r * tint},${grey * 0.9 + g * tint},${grey + b * tint})`;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = gloss ? lineWidth * 0.7 : lineWidth;
        ctx.beginPath();
        const [first, ...rest] = points;
        if (!first) continue;
        ctx.moveTo(first[0], first[1]);
        for (const [x, y] of rest) ctx.lineTo(x, y);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
