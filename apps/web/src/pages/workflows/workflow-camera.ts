// Copiado do OpenBot (SHA 526becc): packages/ui/src/features/workflows/workflow-camera.ts (glideCamera, cameraPath),
// com rendererDuration de packages/ui/src/features/conversation/activity-timing.ts embutido abaixo.
// Única adaptação: os tokens de duração/curva do OpenBot não existem no Althius, então valem os padrões (200/240 ms).
function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function rendererDuration(property: string, fallback: number): number {
  if (prefersReducedMotion()) return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue(property).trim();
  if (value.endsWith("ms")) return Number.parseFloat(value) || fallback;
  if (value.endsWith("s")) return (Number.parseFloat(value) || fallback / 1_000) * 1_000;
  return fallback;
}

export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export type CameraMotion = "step" | "flight";

const RHO = Math.SQRT2;

function cameraPath(from: Camera, to: Camera, view: { width: number; height: number }) {
  const x0 = (view.width / 2 - from.x) / from.scale;
  const y0 = (view.height / 2 - from.y) / from.scale;
  const w0 = view.width / from.scale;
  const x1 = (view.width / 2 - to.x) / to.scale;
  const y1 = (view.height / 2 - to.y) / to.scale;
  const w1 = view.width / to.scale;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d2 = dx * dx + dy * dy;
  const camera = (x: number, y: number, w: number): Camera => {
    const scale = view.width / w;
    return { scale, x: view.width / 2 - x * scale, y: view.height / 2 - y * scale };
  };
  if (d2 < 1e-6) {
    const span = Math.log(w1 / w0);
    return (t: number) => (t >= 1 ? to : camera(x0 + t * dx, y0 + t * dy, w0 * Math.exp(t * span)));
  }
  const d1 = Math.sqrt(d2);
  const b0 = (w1 * w1 - w0 * w0 + RHO ** 4 * d2) / (2 * w0 * RHO ** 2 * d1);
  const b1 = (w1 * w1 - w0 * w0 - RHO ** 4 * d2) / (2 * w1 * RHO ** 2 * d1);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const span = r1 - r0;
  return (t: number) => {
    if (t >= 1) return to;
    const r = r0 + t * span;
    const u = (w0 / (RHO ** 2 * d1)) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
    return camera(x0 + u * dx, y0 + u * dy, (w0 * Math.cosh(r0)) / Math.cosh(r));
  };
}

function curve(token: string): (t: number) => number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token);
  const points = /cubic-bezier\(([^)]+)\)/.exec(value)?.[1]?.split(",").map(Number);
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] =
    points?.length === 4 && points.every(Number.isFinite) ? points : [];
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (t: number) => {
    if (t <= 0 || t >= 1) return Math.min(Math.max(t, 0), 1);
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step += 1) {
      const mid = (low + high) / 2;
      if (at(x1, x2, mid) < t) low = mid;
      else high = mid;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

export function glideCamera(
  from: Camera,
  to: Camera,
  motion: CameraMotion,
  view: { width: number; height: number },
  apply: (camera: Camera, done: boolean) => void,
): () => void {
  const duration =
    motion === "step"
      ? rendererDuration("--openbot-duration-slow", 200)
      : rendererDuration("--openbot-duration-overlay", 240);
  if (duration === 0 || view.width === 0) {
    apply(to, true);
    return () => {};
  }
  const ease = curve(motion === "step" ? "--openbot-ease-out" : "--openbot-ease-in-out");
  const path = cameraPath(from, to, view);
  const start = performance.now();
  let frame = 0;
  const tick = (now: number) => {
    const t = Math.min((now - start) / duration, 1);
    apply(path(ease(t)), t >= 1);
    frame = t < 1 ? requestAnimationFrame(tick) : 0;
  };
  frame = requestAnimationFrame(tick);
  return () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

// Copiado do OpenBot: packages/ui/src/features/workflows/WorkflowCanvas.tsx (smoothstep, dotGrid) e as constantes
// GRID, SNAP, MIN_SCALE, MAX_SCALE, ZOOM_STEP, WHEEL_* e FIT_MARGIN do mesmo arquivo.
const GRID = 20;
export const WORKFLOW_SNAP = 8;
export const WORKFLOW_MIN_SCALE = 0.25;
export const WORKFLOW_MAX_SCALE = 2;
export const WORKFLOW_ZOOM_STEP = 1.2;
export const WORKFLOW_WHEEL_PAN_SPEED = 0.5;
export const WORKFLOW_PINCH_ZOOM_RATE = 0.007;
export const WORKFLOW_WHEEL_ZOOM_RATE = 0.002;
export const WORKFLOW_WHEEL_ZOOM_MAX = Math.log(WORKFLOW_ZOOM_STEP);
export const WORKFLOW_FIT_MARGIN = 64;

function smoothstep(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function dotGrid(camera: Camera) {
  const level = Math.max(0, Math.ceil(Math.log2(1 / camera.scale) - 1e-9));
  const step = GRID * 2 ** level * camera.scale;
  const quarter = step / 4;
  const wrap = (value: number) => (((value - quarter) % step) + step) % step;
  return {
    x: wrap(camera.x),
    y: wrap(camera.y),
    step,
    quarter,
    minor: level === 0 ? 0 : smoothstep((GRID * 2) / 3, GRID, step / 2),
  };
}

export const clampWorkflowScale = (scale: number) =>
  Math.min(Math.max(scale, WORKFLOW_MIN_SCALE), WORKFLOW_MAX_SCALE);

/** Zoom that keeps the world point under `point` (screen px) where it is. */
export function zoomAround(from: Camera, scale: number, point: { x: number; y: number }): Camera {
  const next = clampWorkflowScale(scale);
  return {
    scale: next,
    x: point.x - ((point.x - from.x) * next) / from.scale,
    y: point.y - ((point.y - from.y) * next) / from.scale,
  };
}
