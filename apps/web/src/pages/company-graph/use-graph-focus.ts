// O destaque do grafo: apontar ou focar um nó acende ele, o caminho até a empresa e o que sai dele, e apaga o resto.
// Os elementos recebem `data-focus="hot" | "dim"` direto no DOM, sem renderizar o React de novo; o CSS faz a transição.
// Também cuida das setas do teclado (o foco vai para o vizinho mais próximo) e dos atalhos de zoom.

import type { RefObject } from "react";
import { useEffect } from "react";
import type { CompanyGraphLayout, GraphDirection, GraphNodeCategory } from "./layout";
import { GRAPH_CENTER_ID, litNodeIds, nextNodeInDirection } from "./layout";
import type { createGraphCamera } from "./use-graph-camera";

const ARROWS: Record<string, GraphDirection> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

function nodeIdOf(target: EventTarget | null): string | null {
  return target instanceof Element
    ? (target.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId ?? null)
    : null;
}

function focusVisible(target: EventTarget | null): boolean {
  try {
    return target instanceof Element && target.matches(":focus-visible");
  } catch {
    return false;
  }
}

/** Marks what is lit and what is dimmed. `null` lights everything. */
export function applyGraphFocus(plane: HTMLElement, lit: Set<string> | null) {
  for (const element of plane.querySelectorAll<HTMLElement>("[data-node-id],[data-edge-to]")) {
    if (lit === null) {
      element.removeAttribute("data-focus");
      continue;
    }
    const id = element.dataset.nodeId ?? element.dataset.edgeTo ?? "";
    element.setAttribute("data-focus", lit.has(id) ? "hot" : "dim");
  }
}

export function useGraphFocus({
  viewportRef,
  planeRef,
  layout,
  selected,
  camera,
}: {
  viewportRef: RefObject<HTMLElement | null>;
  planeRef: RefObject<HTMLElement | null>;
  layout: CompanyGraphLayout;
  selected: GraphNodeCategory | null;
  camera: Pick<ReturnType<typeof createGraphCamera>, "fit" | "reveal" | "zoomBy">;
}) {
  useEffect(() => {
    const viewport = viewportRef.current;
    const plane = planeRef.current;
    if (!viewport || !plane) return;

    const positions = new Map<string, { x: number; y: number }>([
      [GRAPH_CENTER_ID, layout.center],
      ...layout.categories.map((c) => [c.id, { x: c.x, y: c.y }] as const),
      ...layout.leaves.map((l) => [l.id, { x: l.x, y: l.y }] as const),
    ]);
    let hovered: string | null = null;
    let focused: string | null = null;
    const refresh = () =>
      applyGraphFocus(plane, litNodeIds(layout, hovered ?? focused ?? selected));
    refresh();

    const onOver = (event: PointerEvent) => {
      hovered = nodeIdOf(event.target);
      refresh();
    };
    const onOut = () => {
      hovered = null;
      refresh();
    };
    const onFocusIn = (event: FocusEvent) => {
      focused = nodeIdOf(event.target);
      refresh();
      // A node reached by keyboard is brought into view; one that was clicked is already where the person looked.
      const point = focused ? positions.get(focused) : undefined;
      if (point && focusVisible(event.target)) camera.reveal(point);
    };
    const onFocusOut = () => {
      focused = null;
      refresh();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const arrow = ARROWS[event.key];
      const from = nodeIdOf(document.activeElement);
      if (arrow && from) {
        const next = nextNodeInDirection(layout, from, arrow);
        if (!next) return;
        event.preventDefault();
        [...plane.querySelectorAll<HTMLElement>("[data-node-id]")]
          .find((el) => el.dataset.nodeId === next)
          ?.focus();
      } else if (event.key === "0") {
        camera.fit();
      } else if (event.key === "+" || event.key === "=") {
        camera.zoomBy(1);
      } else if (event.key === "-") {
        camera.zoomBy(-1);
      }
    };

    viewport.addEventListener("pointerover", onOver);
    viewport.addEventListener("pointerout", onOut);
    viewport.addEventListener("focusin", onFocusIn);
    viewport.addEventListener("focusout", onFocusOut);
    viewport.addEventListener("keydown", onKeyDown);
    return () => {
      viewport.removeEventListener("pointerover", onOver);
      viewport.removeEventListener("pointerout", onOut);
      viewport.removeEventListener("focusin", onFocusIn);
      viewport.removeEventListener("focusout", onFocusOut);
      viewport.removeEventListener("keydown", onKeyDown);
    };
  }, [viewportRef, planeRef, layout, selected, camera]);
}
