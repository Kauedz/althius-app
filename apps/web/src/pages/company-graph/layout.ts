// Layout determinístico do grafo da empresa (ICP) sem dependências externas.
// A empresa fica no centro; as categorias formam um arco em volta dela, à esquerda e à direita, e os itens de cada
// uma saem para fora em colunas curtas. Nada se sobrepõe, o texto cabe e o plano é do tamanho do que há nele.

import type { CompanyListNode, CompanyProfile, CompanyProfileItem } from "@althius/contracts";
import { COMPANY_LIST_NODES } from "@althius/contracts";

export const GRAPH_CATEGORIES = [
  // The four main clusters first (Produto, Dores, ICP, Personas); the rest follow.
  "product",
  "pains",
  "icp",
  "persona",
  "out_of_target",
  "ideal_companies",
  "buying_process",
  "complexity_matrix",
  "sector",
  "website",
] as const;

export type GraphNodeCategory = (typeof GRAPH_CATEGORIES)[number];

/** The four clusters the clean graph shows around the company (spec 25/11): Produto, Dores, ICP, Personas. */
export const PRIMARY_GRAPH_CATEGORIES = [
  "product",
  "pains",
  "icp",
  "persona",
] as const satisfies readonly GraphNodeCategory[];

export const CATEGORY_COLOR_CLASS: Record<GraphNodeCategory, string> = {
  icp: "text-graph-icp",
  persona: "text-graph-persona",
  sector: "text-graph-sector",
  website: "text-graph-website",
  product: "text-graph-product",
  out_of_target: "text-graph-out",
  pains: "text-graph-pains",
  ideal_companies: "text-graph-ideal",
  buying_process: "text-graph-buying-process",
  complexity_matrix: "text-graph-complexity",
};

export const GRAPH_CENTER_ID = "center";

export interface GraphCategoryPosition {
  id: GraphNodeCategory;
  x: number;
  y: number;
  angleRad: number;
  /** -1 for the left of the company, 1 for the right. */
  side: -1 | 1;
  isList: boolean;
  count: number;
}

export interface GraphLeafPosition {
  id: string;
  category: CompanyListNode;
  index: number;
  x: number;
  y: number;
  catX: number;
  catY: number;
  /** The node the connector leaves from: the category, or the leaf before this one in the same row. */
  fromId: string;
  fromX: number;
  fromY: number;
  width: number;
  fullText: string;
  truncatedText: string;
}

export interface CompanyGraphLayout {
  width: number;
  height: number;
  center: { x: number; y: number };
  categories: GraphCategoryPosition[];
  leaves: GraphLeafPosition[];
}

export interface GraphBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const CENTER_WIDTH = 184;
export const CENTER_HEIGHT = 40;
export const CATEGORY_WIDTH = 128;
export const CATEGORY_HEIGHT = 30;
export const LEAF_HEIGHT = 26;
/** The widest a leaf can be drawn (the pill's own maximum). */
const LEAF_MAX_WIDTH = 185;
const LEAF_MIN_WIDTH = 72;
const LEAF_CHAR_WIDTH = 6;
const LEAF_PADDING = 36;
/** Distance between two leaves of one column, between two categories, and from a category to its leaves. */
const ROW_PITCH = 34;
const GROUP_GAP = 26;
const COLUMN_GAP = 28;
/** A category with more leaves than this grows a second column, so a long list stays a reasonable height. */
const COLUMN_ROWS = 8;
/** How far the categories sit from the company at the top and bottom, and how much farther in the middle. */
const ARC_BASE = 176;
const ARC_SWELL = 44;
const GRAPH_PADDING = 36;

export function isListCategory(category: GraphNodeCategory): category is CompanyListNode {
  return (COMPANY_LIST_NODES as readonly string[]).includes(category);
}

export function formatProfileItemText(item: CompanyProfileItem): string {
  const label = item.label?.trim();
  const text = item.text.trim();
  return label ? `${label}: ${text}` : text;
}

export function truncateLeafText(text: string, maxChars = 28): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars).trimEnd()}…`;
}

/** Verifica se duas caixas se sobrepõem (exportado para testes de não-sobreposição). */
export function nodesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + 4 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 4;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** What a leaf's pill is about to measure: the text, at the size the pill draws it. */
export function leafWidth(truncatedText: string): number {
  return Math.min(
    LEAF_MAX_WIDTH,
    Math.max(LEAF_MIN_WIDTH, truncatedText.length * LEAF_CHAR_WIDTH + LEAF_PADDING),
  );
}

/**
 * A connector between two nodes: it leaves and arrives horizontally, so a fan of them reads as a soft tree instead
 * of a spray of straight lines.
 */
export function curvedEdgePath(x1: number, y1: number, x2: number, y2: number): string {
  const pull = (x2 - x1) / 2;
  return `M${x1} ${y1}C${round(x1 + pull)} ${y1} ${round(x2 - pull)} ${y2} ${x2} ${y2}`;
}

/** The height a category and its leaves take: the rows of its tallest column. */
function groupHeight(count: number): number {
  return count === 0
    ? CATEGORY_HEIGHT
    : Math.max(CATEGORY_HEIGHT, (Math.min(count, COLUMN_ROWS) - 1) * ROW_PITCH + LEAF_HEIGHT);
}

export function computeCompanyGraphLayout(profile: CompanyProfile): CompanyGraphLayout {
  const groups = GRAPH_CATEGORIES.map((id) => {
    const isList = isListCategory(id);
    const items = isList ? (profile.nodes[id] ?? []) : [];
    return { id, isList, items, height: groupHeight(items.length) };
  });

  // Cada categoria vai para o lado que está mais baixo; em empate, para a esquerda.
  const sides: { left: typeof groups; right: typeof groups } = { left: [], right: [] };
  const used = { left: -GROUP_GAP, right: -GROUP_GAP };
  for (const group of groups) {
    const side = used.right < used.left ? "right" : "left";
    sides[side].push(group);
    used[side] += GROUP_GAP + group.height;
  }
  const total = Math.max(used.left, used.right, CENTER_HEIGHT);

  const categories: GraphCategoryPosition[] = [];
  const leaves: GraphLeafPosition[] = [];
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  const centerX = 0;
  const centerY = total / 2;
  boxes.push({ x: centerX, y: centerY, w: CENTER_WIDTH, h: CENTER_HEIGHT });

  for (const side of ["left", "right"] as const) {
    const direction = side === "left" ? -1 : 1;
    let top = (total - used[side]) / 2;
    for (const group of sides[side]) {
      // The categories bow around the company: the ones in the middle sit farther out than the ones at the ends.
      const catY = top + group.height / 2;
      const away = Math.min(1, Math.abs(catY - centerY) / (total / 2 || 1));
      const catX = centerX + direction * (ARC_BASE + ARC_SWELL * (1 - away * away));
      categories.push({
        id: group.id,
        x: round(catX),
        y: round(catY),
        angleRad: direction === -1 ? Math.PI : 0,
        side: direction,
        isList: group.isList,
        count: group.items.length,
      });
      boxes.push({ x: catX, y: catY, w: CATEGORY_WIDTH, h: CATEGORY_HEIGHT });
      if (group.isList) {
        const listCategory = group.id as CompanyListNode;
        const entries = group.items.map((item) => {
          const fullText = formatProfileItemText(item);
          const truncatedText = truncateLeafText(fullText, 28);
          return { fullText, truncatedText, width: leafWidth(truncatedText) };
        });
        // Where each column starts: right after the one before it, whose widest leaf sets the room it needs.
        const columns = Math.ceil(entries.length / COLUMN_ROWS);
        const starts: number[] = [];
        let edge = catX + direction * (CATEGORY_WIDTH / 2 + COLUMN_GAP);
        for (let column = 0; column < columns; column++) {
          starts.push(edge);
          const widest = Math.max(
            ...entries.slice(column * COLUMN_ROWS, (column + 1) * COLUMN_ROWS).map((e) => e.width),
          );
          edge += direction * (widest + COLUMN_GAP);
        }
        entries.forEach((entry, index) => {
          const column = Math.floor(index / COLUMN_ROWS);
          const row = index % COLUMN_ROWS;
          const x = (starts[column] ?? catX) + direction * (entry.width / 2);
          const y = top + LEAF_HEIGHT / 2 + row * ROW_PITCH;
          boxes.push({ x, y, w: entry.width, h: LEAF_HEIGHT });
          const before = column > 0 ? leaves[leaves.length - COLUMN_ROWS] : undefined;
          leaves.push({
            id: `${listCategory}-${index}`,
            category: listCategory,
            index,
            x: round(x),
            y: round(y),
            catX: round(catX),
            catY: round(catY),
            fromId: before ? before.id : listCategory,
            fromX: before ? before.x : round(catX),
            fromY: before ? before.y : round(catY),
            width: entry.width,
            fullText: entry.fullText,
            truncatedText: entry.truncatedText,
          });
        });
      }
      top += group.height + GROUP_GAP;
    }
  }

  // O plano é do tamanho do que há nele, com uma margem; a tela encaixa o plano na área visível.
  const minX = Math.min(...boxes.map((b) => b.x - b.w / 2));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w / 2));
  const minY = Math.min(...boxes.map((b) => b.y - b.h / 2));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h / 2));
  const dx = GRAPH_PADDING - minX;
  const dy = GRAPH_PADDING - minY;
  for (const category of categories) {
    category.x = round(category.x + dx);
    category.y = round(category.y + dy);
  }
  for (const leaf of leaves) {
    leaf.x = round(leaf.x + dx);
    leaf.y = round(leaf.y + dy);
    leaf.catX = round(leaf.catX + dx);
    leaf.catY = round(leaf.catY + dy);
    leaf.fromX = round(leaf.fromX + dx);
    leaf.fromY = round(leaf.fromY + dy);
  }

  return {
    width: Math.ceil(maxX - minX + GRAPH_PADDING * 2),
    height: Math.ceil(maxY - minY + GRAPH_PADDING * 2),
    center: { x: round(centerX + dx), y: round(centerY + dy) },
    categories,
    leaves,
  };
}

/** The box a category and all its leaves take, for framing the camera on it. */
export function groupBounds(layout: CompanyGraphLayout, category: GraphNodeCategory): GraphBox {
  const own = layout.categories.find((c) => c.id === category);
  if (!own) return { x0: 0, y0: 0, x1: layout.width, y1: layout.height };
  const box = {
    x0: own.x - CATEGORY_WIDTH / 2,
    y0: own.y - CATEGORY_HEIGHT / 2,
    x1: own.x + CATEGORY_WIDTH / 2,
    y1: own.y + CATEGORY_HEIGHT / 2,
  };
  for (const leaf of layout.leaves) {
    if (leaf.category !== category) continue;
    box.x0 = Math.min(box.x0, leaf.x - leaf.width / 2);
    box.x1 = Math.max(box.x1, leaf.x + leaf.width / 2);
    box.y0 = Math.min(box.y0, leaf.y - LEAF_HEIGHT / 2);
    box.y1 = Math.max(box.y1, leaf.y + LEAF_HEIGHT / 2);
  }
  return box;
}

/**
 * What lights up when a node is pointed at: the node, the path back to the company, and what hangs off it.
 * `null` lights everything (the company itself, or nothing pointed at).
 */
export function litNodeIds(layout: CompanyGraphLayout, id: string | null): Set<string> | null {
  if (id === null || id === GRAPH_CENTER_ID) return null;
  const lit = new Set<string>([GRAPH_CENTER_ID, id]);
  const category = layout.categories.find((c) => c.id === id);
  if (category) {
    for (const leaf of layout.leaves) if (leaf.category === id) lit.add(leaf.id);
    return lit;
  }
  const leaf = layout.leaves.find((l) => l.id === id);
  if (!leaf) return null;
  lit.add(leaf.category);
  // Follow the connectors back through the columns to the category.
  for (let from = leaf.fromId; from !== leaf.category; ) {
    lit.add(from);
    const before = layout.leaves.find((l) => l.id === from);
    if (!before) break;
    from = before.fromId;
  }
  return lit;
}

export type GraphDirection = "left" | "right" | "up" | "down";

/** The node an arrow key moves to: the nearest one in that direction, favouring the ones in line. */
export function nextNodeInDirection(
  layout: CompanyGraphLayout,
  fromId: string,
  direction: GraphDirection,
): string | null {
  const nodes = [
    { id: GRAPH_CENTER_ID, x: layout.center.x, y: layout.center.y },
    ...layout.categories.map((c) => ({ id: c.id as string, x: c.x, y: c.y })),
    ...layout.leaves.map((l) => ({ id: l.id, x: l.x, y: l.y })),
  ];
  const from = nodes.find((n) => n.id === fromId);
  if (!from) return null;
  const horizontal = direction === "left" || direction === "right";
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  let best: { id: string; score: number } | null = null;
  for (const node of nodes) {
    if (node.id === fromId) continue;
    const along = (horizontal ? node.x - from.x : node.y - from.y) * sign;
    if (along <= 1) continue;
    const across = Math.abs(horizontal ? node.y - from.y : node.x - from.x);
    const score = along + across * 2.5;
    if (!best || score < best.score) best = { id: node.id, score };
  }
  return best?.id ?? null;
}
