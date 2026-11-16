/**
 * Crayon-scribble covers drawn in code: dense black hatching over a pink-to-orange glow, a few loose loops across it.
 * Each variant is a fixed recipe (where the colour sits, the angle of the strokes, how loopy the pen gets) and a seed,
 * so a variant is the same every time. A cover is drawn once on a canvas, kept as an image, and used as a background.
 */

const WIDTH = 960;
const HEIGHT = 416;
/** The recipes were tuned at 1200 wide; sizes of strokes and loops follow the canvas. */
const K = WIDTH / 1200;

/** A soft patch of colour: centre and radii as fractions of the cover, where it sits between pink (0) and orange (1). */
type Glow = readonly [cx: number, cy: number, rx: number, ry: number, hue: number, weight: number];

type Recipe = {
  /** Angle of the hatching, in degrees. */
  angle: number;
  /** How often the pen strays into a long loop, 0 to 1. */
  loops: number;
  glows: readonly Glow[];
  seed: number;
};

const RECIPES: readonly Recipe[] = [
  {
    angle: -18,
    loops: 0.1,
    seed: 11,
    glows: [
      [0.42, 0.12, 0.45, 0.3, 0.08, 1],
      [0.76, 0.14, 0.3, 0.3, 0.92, 1],
      [0.62, 0.42, 0.17, 0.2, 0.8, 0.85],
    ],
  },
  {
    angle: -22,
    loops: 0.75,
    seed: 23,
    glows: [
      [0.12, 0.75, 0.2, 0.3, 0.1, 0.85],
      [0.45, 0.18, 0.32, 0.26, 0.15, 0.85],
      [0.86, 0.2, 0.28, 0.36, 0.92, 1],
      [0.7, 0.66, 0.15, 0.2, 0.85, 0.65],
    ],
  },
  {
    angle: -30,
    loops: 0.25,
    seed: 37,
    glows: [
      [0.1, 0.2, 0.32, 0.36, 0.05, 1],
      [0.5, 0.25, 0.3, 0.26, 0.5, 0.9],
      [0.82, 0.1, 0.26, 0.22, 0.95, 0.85],
    ],
  },
  {
    angle: -14,
    loops: 0.2,
    seed: 41,
    glows: [
      [0.8, 0.12, 0.34, 0.26, 0.45, 1],
      [0.58, 0.28, 0.2, 0.12, 0.75, 0.9],
    ],
  },
  {
    angle: -20,
    loops: 0.95,
    seed: 53,
    glows: [
      [0.36, 0.3, 0.26, 0.3, 0.1, 1],
      [0.76, 0.24, 0.26, 0.26, 0.92, 1],
      [0.1, 0.82, 0.12, 0.15, 0.2, 0.65],
    ],
  },
  {
    angle: -6,
    loops: 0.05,
    seed: 67,
    glows: [
      [0.3, 0.05, 0.75, 0.13, 0.05, 1],
      [0.8, 0.16, 0.5, 0.15, 0.95, 1],
      [0.3, 0.22, 0.4, 0.06, 0.6, 0.6],
    ],
  },
];

/** How many scribble covers there are. */
export const SCRIBBLE_COVERS = RECIPES.length;

const PINK: Rgb = [236, 22, 122];
const RED: Rgb = [255, 66, 58];
const ORANGE: Rgb = [255, 138, 8];
type Rgb = readonly [number, number, number];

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

/** Smooth value noise in 0..1: random values on a grid, blended, so the edge of the colour wanders. */
function makeNoise(random: () => number) {
  const size = 64;
  const grid = Array.from({ length: size * size }, () => random());
  const at = (x: number, y: number) => grid[(y & (size - 1)) * size + (x & (size - 1))] ?? 0;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = ease(x - x0);
    const fy = ease(y - y0);
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function glowColor(hue: number): Rgb {
  return hue < 0.5 ? mix(PINK, RED, hue * 2) : mix(RED, ORANGE, (hue - 0.5) * 2);
}

/** 0 below `from`, 1 above `to`, eased between. */
const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const rgba = ([r, g, b]: Rgb, alpha: number) =>
  `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;

/** Cells of the colour map, which is worked out once per cover so the pen can look it up cheaply. */
const GRID_W = 96;
const GRID_H = 42;
/** How long the drawing may hold the page before it lets go of it for a moment, in ms. */
const SLICE_MS = 8;

async function drawRecipe(ctx: CanvasRenderingContext2D, recipe: Recipe) {
  const random = mulberry32(recipe.seed);
  const noise = makeNoise(mulberry32(recipe.seed * 7 + 1));

  // How much colour (0 to 1) and which hue sits at each cell, as fractions of the cover.
  const lightGrid = new Float32Array(GRID_W * GRID_H);
  const hueGrid = new Float32Array(GRID_W * GRID_H);
  for (let gy = 0; gy < GRID_H; gy += 1) {
    for (let gx = 0; gx < GRID_W; gx += 1) {
      const x = gx / (GRID_W - 1);
      const y = gy / (GRID_H - 1);
      let dark = 1;
      let hue = 0;
      let total = 0;
      for (const [cx, cy, rx, ry, h, w] of recipe.glows) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const k = w * Math.exp(-(dx * dx + dy * dy));
        dark *= 1 - k;
        hue += h * k;
        total += k;
      }
      const wander = (noise(x * 7, y * 7 * (HEIGHT / WIDTH) * 2.3) - 0.5) * 0.55;
      lightGrid[gy * GRID_W + gx] = Math.min(1, Math.max(0, 1 - dark + wander));
      hueGrid[gy * GRID_W + gx] = total > 0 ? hue / total : 0.5;
    }
  }
  const cellAt = (x: number, y: number) =>
    Math.min(GRID_H - 1, Math.max(0, Math.round((y / HEIGHT) * (GRID_H - 1)))) * GRID_W +
    Math.min(GRID_W - 1, Math.max(0, Math.round((x / WIDTH) * (GRID_W - 1))));

  // A dark ground that already holds the glow's tint, so no paper shows between the strokes.
  ctx.fillStyle = "#0b0709";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (const [cx, cy, rx, ry, hue, weight] of recipe.glows) {
    ctx.save();
    ctx.translate(cx * WIDTH, cy * HEIGHT);
    ctx.scale(rx * WIDTH, ry * HEIGHT);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, rgba(glowColor(hue), 0.42 * weight));
    gradient.addColorStop(1, rgba(glowColor(hue), 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const theta = (recipe.angle * Math.PI) / 180;
  const dir = [Math.cos(theta), Math.sin(theta)] as const;
  const normal = [-dir[1], dir[0]] as const;
  const reach = Math.hypot(WIDTH, HEIGHT);
  const centre = [WIDTH / 2, HEIGHT / 2] as const;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  let sliceStart = performance.now();
  const breathe = async () => {
    if (performance.now() - sliceStart < SLICE_MS) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    sliceStart = performance.now();
  };

  /** One sweep of the pen over the whole cover: `pick` says, per stretch, whether the pen is down and in what colour. */
  const sweep = async (
    spacing: number,
    pick: (light: number, hue: number, roll: number) => { color: string; width: number } | null,
  ) => {
    let forward = true;
    for (let s = -reach / 2; s < reach / 2; s += spacing * (0.7 + random() * 0.6)) {
      let u = forward ? -reach / 2 : reach / 2;
      let previous: readonly [number, number] | null = null;
      while (forward ? u < reach / 2 : u > -reach / 2) {
        const step = (11 + random() * 20) * K;
        const drift = (random() - 0.5) * 5 * K;
        const x = centre[0] + dir[0] * u + normal[0] * (s + drift);
        const y = centre[1] + dir[1] * u + normal[1] * (s + drift);
        u += forward ? step : -step;
        if (previous && x > -40 && x < WIDTH + 40 && y > -40 && y < HEIGHT + 40) {
          const cell = cellAt(x, y);
          const pen = pick(lightGrid[cell] ?? 0, hueGrid[cell] ?? 0.5, random());
          if (pen) {
            ctx.strokeStyle = pen.color;
            ctx.lineWidth = pen.width;
            ctx.beginPath();
            ctx.moveTo(previous[0], previous[1]);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
        }
        previous = [x, y];
      }
      forward = !forward;
      await breathe();
    }
  };

  const tone = () => 0.88 + random() * 0.24;

  // Colour first: solid where the glow is, thinning out towards its edge.
  for (let pass = 0; pass < 2; pass += 1) {
    await sweep(3.6 * K, (light, hue, roll) => {
      if (roll > ramp(0.1, 0.45, light)) return null;
      const shade = tone();
      const [r, g, b] = glowColor(Math.min(1, Math.max(0, hue + (random() - 0.5) * 0.12)));
      return {
        color: rgba([r * shade, g * shade, b * shade], 0.95),
        width: (2.7 + random() * 1.1) * K,
      };
    });
  }
  // Then the black over the rest, and a little into the colour's edge, as if the pen had run over it.
  for (let pass = 0; pass < 2; pass += 1) {
    await sweep(3.3 * K, (light, _hue, roll) => {
      if (roll > 1 - ramp(0.3, 0.78, light)) return null;
      // Mostly black, with the odd grey, plum or deep-red pass that gives the black its grain.
      const kind = random();
      const grey = 5 + Math.round(random() * 14);
      const color =
        kind < 0.8
          ? `rgba(${grey},${grey - 2},${grey},0.95)`
          : kind < 0.93
            ? `rgba(${28 + grey},${8 + grey / 2},${34 + grey},0.9)`
            : `rgba(${60 + grey},6,${36 + grey},0.85)`;
      return { color, width: (2.9 + random() * 1.2) * K };
    });
  }

  // Long loops, thin and loose, drawn in whatever colour lies under them.
  const loops = Math.round(recipe.loops * 34);
  for (let i = 0; i < loops; i += 1) {
    const x = random() * WIDTH;
    const y = random() * HEIGHT;
    const size = (70 + random() * 190) * K;
    const cell = cellAt(x, y);
    const color =
      (lightGrid[cell] ?? 0) > 0.45 || random() < 0.4
        ? rgba(glowColor(hueGrid[cell] ?? 0.5), 0.9)
        : `rgba(${20 + Math.round(random() * 20)},12,16,0.85)`;
    ctx.strokeStyle = color;
    ctx.lineWidth = (1.7 + random() * 1) * K;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const turns = 2 + Math.floor(random() * 3);
    let px = x;
    let py = y;
    for (let t = 0; t < turns; t += 1) {
      const nx = px + dir[0] * size * (0.6 + random() * 0.8) + (random() - 0.5) * size * 0.6;
      const ny = py + dir[1] * size * (0.6 + random() * 0.8) + (random() - 0.5) * size * 0.9;
      ctx.bezierCurveTo(
        px + normal[0] * size * (random() - 0.5) * 1.8,
        py + normal[1] * size * (random() - 0.5) * 1.8,
        nx + normal[0] * size * (random() - 0.5) * 1.8,
        ny + normal[1] * size * (random() - 0.5) * 1.8,
        nx,
        ny,
      );
      px = nx;
      py = ny;
    }
    ctx.stroke();
  }
}

const drawn = new Map<number, string>();
const drawing = new Map<number, Promise<string>>();
/** One cover at a time, so drawing several does not hold the page for the sum of them. */
let queue: Promise<unknown> = Promise.resolve();

const indexOf = (variant: number) => ((variant % RECIPES.length) + RECIPES.length) % RECIPES.length;

/** Cover `variant` if it has been drawn already; undefined while it has not. */
export function cachedScribbleCover(variant: number): string | undefined {
  return drawn.get(indexOf(variant));
}

/**
 * The image (a data URL) of scribble cover `variant`. It is drawn in slices, so the page stays responsive while it is
 * made, once per cover; empty where there is no canvas.
 */
export function scribbleCover(variant: number): Promise<string> {
  const index = indexOf(variant);
  const kept = drawn.get(index);
  if (kept !== undefined) return Promise.resolve(kept);
  const pending = drawing.get(index);
  if (pending) return pending;
  const recipe = RECIPES[index];
  const task = queue.then(async () => {
    let url = "";
    if (recipe && typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await drawRecipe(ctx, recipe);
        url = canvas.toDataURL("image/webp", 0.86);
      }
    }
    drawn.set(index, url);
    drawing.delete(index);
    return url;
  });
  queue = task.catch(() => undefined);
  drawing.set(index, task);
  return task;
}
