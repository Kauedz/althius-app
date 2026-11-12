// O tempo da entrada do grafo: ele chega do centro para fora. A empresa primeiro, depois as categorias uma a uma, e
// os itens de cada categoria logo atrás dela; cada conexão é desenhada um instante antes do nó em que termina.
// As curvas de easing e a duração de cada movimento ficam em company-graph.css; aqui só o escalonamento.

import type { GraphLeafPosition } from "./layout";

const CATEGORY_START_MS = 140;
const CATEGORY_STEP_MS = 55;
const LEAF_AFTER_CATEGORY_MS = 200;
const LEAF_STEP_MS = 24;
const COLUMN_STEP_MS = 70;
/** However many items there are, the whole entrance is over in about a second. */
const MAX_DELAY_MS = 900;
/** An edge starts drawing this long before the node it ends at appears. */
const EDGE_LEAD_MS = 90;
/** After this the entrance is over and nodes added later simply appear. */
export const INTRO_MS = 1600;

export function categoryDelay(index: number): number {
  return CATEGORY_START_MS + index * CATEGORY_STEP_MS;
}

export function leafDelay(categoryIndex: number, leaf: Pick<GraphLeafPosition, "index">): number {
  const row = leaf.index % 8;
  const column = Math.floor(leaf.index / 8);
  return Math.min(
    MAX_DELAY_MS,
    categoryDelay(categoryIndex) +
      LEAF_AFTER_CATEGORY_MS +
      row * LEAF_STEP_MS +
      column * COLUMN_STEP_MS,
  );
}

export function edgeDelay(nodeDelayMs: number): number {
  return Math.max(0, nodeDelayMs - EDGE_LEAD_MS);
}
