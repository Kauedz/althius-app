// Matemática da câmera do grafo: onde o plano está na tela e como ele se move. Puro, sem DOM, para ser testado.
// A câmera é uma translação mais uma escala do plano (origem no canto superior esquerdo do plano).

import type { GraphBox } from "./layout";

export interface GraphCamera {
  x: number;
  y: number;
  k: number;
}

export interface GraphSize {
  width: number;
  height: number;
}

/** O zoom do usuário, em porcentagem do enquadramento: 100% é o grafo inteiro na área visível. */
export const MIN_ZOOM = 50;
export const MAX_ZOOM = 200;
export const ZOOM_STEP = 10;

export function clampGraphZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value)));
}

/** The scale that puts the whole plane in the viewport, never magnifying it past its natural size. */
export function fitScale(viewport: GraphSize, world: GraphSize): number {
  if (viewport.width <= 0 || viewport.height <= 0) return 1;
  return Math.min(1, viewport.width / world.width, viewport.height / world.height);
}

/** The whole plane, centred. */
export function fitCamera(viewport: GraphSize, world: GraphSize): GraphCamera {
  const k = fitScale(viewport, world);
  return {
    k,
    x: (viewport.width - world.width * k) / 2,
    y: (viewport.height - world.height * k) / 2,
  };
}

export function zoomPercent(camera: GraphCamera, fit: number): number {
  return clampGraphZoom((camera.k / fit) * 100);
}

/** Zooms by `factor` keeping the point under (px, py), in viewport pixels, where it is. */
export function zoomAt(
  camera: GraphCamera,
  factor: number,
  px: number,
  py: number,
  fit: number,
): GraphCamera {
  const k = Math.max((fit * MIN_ZOOM) / 100, Math.min((fit * MAX_ZOOM) / 100, camera.k * factor));
  const ratio = k / camera.k;
  return { k, x: px - (px - camera.x) * ratio, y: py - (py - camera.y) * ratio };
}

/** How far past the plane's edge the view may drift, so the graph can't be lost off screen. */
const PAN_SLACK = 96;

function clampAxis(offset: number, content: number, view: number): number {
  return content <= view
    ? Math.max(-PAN_SLACK, Math.min(view - content + PAN_SLACK, offset))
    : Math.max(view - content - PAN_SLACK, Math.min(PAN_SLACK, offset));
}

export function clampCamera(
  camera: GraphCamera,
  viewport: GraphSize,
  world: GraphSize,
): GraphCamera {
  return {
    k: camera.k,
    x: clampAxis(camera.x, world.width * camera.k, viewport.width),
    y: clampAxis(camera.y, world.height * camera.k, viewport.height),
  };
}

/** A box of the plane, centred and as large as fits, but never farther in than `MAX_FRAME_ZOOM` times the fit. */
const MAX_FRAME_ZOOM = 1.7;
const FRAME_PADDING = 48;

export function frameBox(box: GraphBox, viewport: GraphSize, world: GraphSize): GraphCamera {
  const fit = fitScale(viewport, world);
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  const k = Math.min(
    fit * MAX_FRAME_ZOOM,
    (viewport.width - FRAME_PADDING * 2) / width,
    (viewport.height - FRAME_PADDING * 2) / height,
  );
  // A box nearly as big as the plane is just the plane.
  if (!(k > fit * 1.08)) return fitCamera(viewport, world);
  return clampCamera(
    {
      k,
      x: viewport.width / 2 - ((box.x0 + box.x1) / 2) * k,
      y: viewport.height / 2 - ((box.y0 + box.y1) / 2) * k,
    },
    viewport,
    world,
  );
}

/** Moves the camera the least it takes for a point of the plane to be at least `margin` px inside the viewport. */
export function revealPoint(
  camera: GraphCamera,
  point: { x: number; y: number },
  viewport: GraphSize,
  margin: number,
): GraphCamera {
  const sx = camera.x + point.x * camera.k;
  const sy = camera.y + point.y * camera.k;
  const shift = (screen: number, view: number) =>
    screen < margin ? margin - screen : screen > view - margin ? view - margin - screen : 0;
  const dx = shift(sx, viewport.width);
  const dy = shift(sy, viewport.height);
  return dx === 0 && dy === 0 ? camera : { ...camera, x: camera.x + dx, y: camera.y + dy };
}

/** The plane's point under a viewport pixel. */
export function screenToWorld(camera: GraphCamera, px: number, py: number) {
  return { x: (px - camera.x) / camera.k, y: (py - camera.y) / camera.k };
}

/** Whether a camera has settled on its target: close enough that another frame would draw nothing new. */
export function cameraSettled(a: GraphCamera, b: GraphCamera): boolean {
  return Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05 && Math.abs(a.k - b.k) < 0.0005;
}

/** One step of exponential smoothing toward a target: the same glide at any frame rate. */
export function smoothStep(current: number, target: number, dtMs: number, timeConstantMs: number) {
  return current + (target - current) * (1 - Math.exp(-dtMs / timeConstantMs));
}
