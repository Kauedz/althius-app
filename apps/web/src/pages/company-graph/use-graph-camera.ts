// A câmera do grafo: arrastar, zoom por roda e pinça, inércia e enquadramento. Tudo acontece fora do React: a
// posição vai direto para o `transform` do plano (e a porcentagem para o seu texto), então mover a câmera não
// renderiza a árvore de novo. O laço de animação só roda enquanto algo ainda está se movendo.

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GraphCamera, GraphSize } from "./graph-camera";
import {
  cameraSettled,
  clampCamera,
  clampGraphZoom,
  fitCamera,
  fitScale,
  frameBox,
  revealPoint,
  screenToWorld,
  smoothStep,
  ZOOM_STEP,
  zoomAt,
  zoomPercent,
} from "./graph-camera";
import type { GraphBox } from "./layout";

/** How long the camera takes to catch up with where it was sent, and the same for the parallax. */
const GLIDE_MS = 110;
const PARALLAX_MS = 160;
/** The most a node drifts with the pointer, in plane units: enough to feel alive, not enough to notice. */
const PARALLAX_REACH = 5;
/** How much farther a released drag carries, in ms of the speed it was let go at. */
const INERTIA_MS = 180;
const MIN_FLING = 0.04;

interface Elements {
  viewport: HTMLElement;
  plane: HTMLElement;
  label: HTMLElement | null;
  pattern: SVGPatternElement | null;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function createGraphCamera(onZoom: (percent: number) => void) {
  let els: Elements | null = null;
  let viewport: GraphSize = { width: 0, height: 0 };
  let world: GraphSize = { width: 1, height: 1 };
  let fit = 1;
  let cur: GraphCamera = { x: 0, y: 0, k: 1 };
  let tgt: GraphCamera = { x: 0, y: 0, k: 1 };
  /** Until the person moves the view it follows the fit, so resizing keeps the whole graph in sight. */
  let pristine = true;
  let frame = 0;
  let last = 0;
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };

  function apply() {
    if (!els) return;
    els.plane.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0) scale(${cur.k})`;
    els.plane.style.setProperty("--cg-gx", `${parallax.x.toFixed(2)}px`);
    els.plane.style.setProperty("--cg-gy", `${parallax.y.toFixed(2)}px`);
    els.pattern?.setAttribute("patternTransform", `translate(${cur.x} ${cur.y})`);
  }

  function showZoom() {
    const percent = zoomPercent(tgt, fit);
    if (els?.label) els.label.textContent = `${percent}%`;
    onZoom(percent);
  }

  function tick(now: number) {
    frame = 0;
    const dt = Math.min(64, now - last);
    last = now;
    cur = {
      x: smoothStep(cur.x, tgt.x, dt, GLIDE_MS),
      y: smoothStep(cur.y, tgt.y, dt, GLIDE_MS),
      k: smoothStep(cur.k, tgt.k, dt, GLIDE_MS),
    };
    parallax.x = smoothStep(parallax.x, parallax.tx, dt, PARALLAX_MS);
    parallax.y = smoothStep(parallax.y, parallax.ty, dt, PARALLAX_MS);
    const cameraDone = cameraSettled(cur, tgt);
    const parallaxDone =
      Math.abs(parallax.x - parallax.tx) < 0.02 && Math.abs(parallax.y - parallax.ty) < 0.02;
    if (cameraDone) cur = { ...tgt };
    if (parallaxDone) {
      parallax.x = parallax.tx;
      parallax.y = parallax.ty;
    }
    apply();
    if (!cameraDone || !parallaxDone) frame = requestAnimationFrame(tick);
  }

  function kick() {
    if (frame || !els) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  /** Sends the camera somewhere: it glides there, or jumps when asked to or when motion is reduced. */
  function goTo(next: GraphCamera, jump = false) {
    tgt = clampCamera(next, viewport, world);
    showZoom();
    if (jump || prefersReducedMotion()) {
      cur = { ...tgt };
      apply();
    } else {
      kick();
    }
  }

  function measure() {
    if (!els) return;
    const width = els.viewport.clientWidth;
    const height = els.viewport.clientHeight;
    if (width === 0 || height === 0) return;
    const wasMeasured = viewport.width > 0;
    const center = wasMeasured ? screenToWorld(tgt, viewport.width / 2, viewport.height / 2) : null;
    const percent = zoomPercent(tgt, fit);
    viewport = { width, height };
    fit = fitScale(viewport, world);
    if (pristine || !center) {
      goTo(fitCamera(viewport, world), true);
    } else {
      const k = (fit * percent) / 100;
      goTo({ k, x: width / 2 - center.x * k, y: height / 2 - center.y * k }, true);
    }
  }

  // --- pointer: drag to pan, two fingers to pinch, wheel to zoom ---------------------------------------------

  const pointers = new Map<number, { x: number; y: number }>();
  let velocity = { x: 0, y: 0 };
  let lastMove = 0;

  function local(event: { clientX: number; clientY: number }) {
    const rect = els?.viewport.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  function holdStill() {
    tgt = { ...cur };
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest("button, [data-graph-control]"))
      return;
    els?.viewport.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    holdStill();
    velocity = { x: 0, y: 0 };
    lastMove = event.timeStamp;
    els?.viewport.setAttribute("data-dragging", "true");
  }

  function onPointerMove(event: PointerEvent) {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      // Not dragging: nodes drift a hair toward where the pointer is.
      if (event.pointerType === "mouse" && els && !prefersReducedMotion() && viewport.width > 0) {
        const at = local(event);
        parallax.tx =
          Math.max(-1, Math.min(1, (at.x / viewport.width - 0.5) * 2)) * -PARALLAX_REACH;
        parallax.ty =
          Math.max(-1, Math.min(1, (at.y / viewport.height - 0.5) * 2)) * -PARALLAX_REACH;
        kick();
      }
      return;
    }
    const next = { x: event.clientX, y: event.clientY };
    if (pointers.size === 1) {
      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      const dt = Math.max(1, event.timeStamp - lastMove);
      velocity = { x: velocity.x * 0.6 + (dx / dt) * 0.4, y: velocity.y * 0.6 + (dy / dt) * 0.4 };
      lastMove = event.timeStamp;
      pointers.set(event.pointerId, next);
      pristine = false;
      cur = clampCamera({ ...cur, x: cur.x + dx, y: cur.y + dy }, viewport, world);
      tgt = { ...cur };
      apply();
    } else if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (!other) return;
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      const centerBefore = local({
        clientX: (previous.x + other.x) / 2,
        clientY: (previous.y + other.y) / 2,
      });
      const centerAfter = local({
        clientX: (next.x + other.x) / 2,
        clientY: (next.y + other.y) / 2,
      });
      pointers.set(event.pointerId, next);
      pristine = false;
      const zoomed =
        before > 0 ? zoomAt(cur, after / before, centerBefore.x, centerBefore.y, fit) : cur;
      cur = clampCamera(
        {
          ...zoomed,
          x: zoomed.x + centerAfter.x - centerBefore.x,
          y: zoomed.y + centerAfter.y - centerBefore.y,
        },
        viewport,
        world,
      );
      tgt = { ...cur };
      apply();
      showZoom();
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    els?.viewport.releasePointerCapture?.(event.pointerId);
    if (pointers.size > 0) return;
    els?.viewport.removeAttribute("data-dragging");
    const flung = event.type === "pointerup" && event.timeStamp - lastMove < 90;
    const speed = Math.hypot(velocity.x, velocity.y);
    if (flung && speed > MIN_FLING && !prefersReducedMotion()) {
      goTo({ ...cur, x: cur.x + velocity.x * INERTIA_MS, y: cur.y + velocity.y * INERTIA_MS });
    }
    velocity = { x: 0, y: 0 };
  }

  function onPointerLeave() {
    parallax.tx = 0;
    parallax.ty = 0;
    kick();
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    const at = local(event);
    pristine = false;
    goTo(
      zoomAt(
        tgt,
        Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0018)),
        at.x,
        at.y,
        fit,
      ),
    );
  }

  function onDoubleClick(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest("button, [data-graph-control]"))
      return;
    api.fit();
  }

  const api = {
    attach(next: Elements) {
      els = next;
      const { viewport: area } = next;
      area.addEventListener("pointerdown", onPointerDown);
      area.addEventListener("pointermove", onPointerMove);
      area.addEventListener("pointerup", onPointerUp);
      area.addEventListener("pointercancel", onPointerUp);
      area.addEventListener("pointerleave", onPointerLeave);
      area.addEventListener("wheel", onWheel, { passive: false });
      area.addEventListener("dblclick", onDoubleClick);
      apply();
      measure();
      let observer: ResizeObserver | undefined;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(area);
      }
      return () => {
        observer?.disconnect();
        area.removeEventListener("pointerdown", onPointerDown);
        area.removeEventListener("pointermove", onPointerMove);
        area.removeEventListener("pointerup", onPointerUp);
        area.removeEventListener("pointercancel", onPointerUp);
        area.removeEventListener("pointerleave", onPointerLeave);
        area.removeEventListener("wheel", onWheel);
        area.removeEventListener("dblclick", onDoubleClick);
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        pointers.clear();
        els = null;
      };
    },
    setWorld(next: GraphSize) {
      world = next;
      fit = fitScale(viewport, world);
      measure();
      showZoom();
    },
    zoomBy(steps: number) {
      pristine = false;
      const percent = clampGraphZoom(zoomPercent(tgt, fit) + steps * ZOOM_STEP);
      const factor = (fit * percent) / 100 / tgt.k;
      goTo(zoomAt(tgt, factor, viewport.width / 2, viewport.height / 2, fit));
    },
    fit() {
      pristine = true;
      goTo(fitCamera(viewport, world));
    },
    frame(box: GraphBox) {
      const next = frameBox(box, viewport, world);
      pristine = cameraSettled(next, fitCamera(viewport, world));
      goTo(next);
    },
    reveal(point: { x: number; y: number }, margin = 72) {
      const next = revealPoint(tgt, point, viewport, margin);
      if (next === tgt) return;
      pristine = false;
      goTo(next);
    },
  };
  return api;
}

export function useGraphCamera(world: GraphSize) {
  const [atMin, setAtMin] = useState(false);
  const [atMax, setAtMax] = useState(false);
  const camera = useMemo(
    () =>
      createGraphCamera((percent) => {
        setAtMin(percent <= 50);
        setAtMax(percent >= 200);
      }),
    [],
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const patternRef = useRef<SVGPatternElement>(null);

  useLayoutEffect(() => {
    camera.setWorld({ width: world.width, height: world.height });
  }, [camera, world.width, world.height]);

  useLayoutEffect(() => {
    if (!viewportRef.current || !planeRef.current) return;
    return camera.attach({
      viewport: viewportRef.current,
      plane: planeRef.current,
      label: zoomLabelRef.current,
      pattern: patternRef.current,
    });
  }, [camera]);

  return { camera, viewportRef, planeRef, zoomLabelRef, patternRef, atMin, atMax };
}
