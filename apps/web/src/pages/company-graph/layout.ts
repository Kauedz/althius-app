// Layout determinístico do grafo da empresa (ICP) sem dependências externas.
// A empresa fica no centro; as categorias ficam à esquerda e à direita, e os itens de cada uma ficam empilhados na
// borda de fora da categoria. Assim nada se sobrepõe, o texto cabe e o plano é do tamanho do que há nele.

import type { CompanyListNode, CompanyProfile, CompanyProfileItem } from "@althius/contracts";
import { COMPANY_LIST_NODES } from "@althius/contracts";

export const GRAPH_CATEGORIES = [
  "icp",
  "persona",
  "product",
  "pains",
  "out_of_target",
  "sector",
  "website",
] as const;

export type GraphNodeCategory = (typeof GRAPH_CATEGORIES)[number];

export const CATEGORY_COLOR_CLASS: Record<GraphNodeCategory, string> = {
  icp: "text-graph-icp",
  persona: "text-graph-persona",
  sector: "text-graph-sector",
  website: "text-graph-website",
  product: "text-graph-product",
  out_of_target: "text-graph-out",
  pains: "text-graph-pains",
};

export interface GraphCategoryPosition {
  id: GraphNodeCategory;
  x: number;
  y: number;
  angleRad: number;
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

const CENTER_WIDTH = 148;
const CENTER_HEIGHT = 34;
const CATEGORY_WIDTH = 112;
const CATEGORY_HEIGHT = 28;
const LEAF_HEIGHT = 26;
/** The widest a leaf can be drawn (the pill's own maximum). */
const LEAF_MAX_WIDTH = 185;
const LEAF_MIN_WIDTH = 72;
const LEAF_CHAR_WIDTH = 6;
const LEAF_PADDING = 26;
/** Distance between two leaves of one category, between two categories, and from a category to its leaves. */
const ROW_PITCH = 32;
const GROUP_GAP = 24;
const COLUMN_GAP = 30;
/** How far the categories sit from the company, and the margin kept around everything. */
const CENTER_TO_CATEGORY = 168;
const GRAPH_PADDING = 28;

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

/** The height a category and its stacked leaves take. */
function groupHeight(count: number): number {
  return count === 0
    ? CATEGORY_HEIGHT
    : Math.max(CATEGORY_HEIGHT, (count - 1) * ROW_PITCH + LEAF_HEIGHT);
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
      const catX = centerX + direction * CENTER_TO_CATEGORY;
      const catY = top + group.height / 2;
      categories.push({
        id: group.id,
        x: round(catX),
        y: round(catY),
        angleRad: direction === -1 ? Math.PI : 0,
        isList: group.isList,
        count: group.items.length,
      });
      boxes.push({ x: catX, y: catY, w: CATEGORY_WIDTH, h: CATEGORY_HEIGHT });
      if (group.isList) {
        const listCategory = group.id as CompanyListNode;
        group.items.forEach((item, index) => {
          const fullText = formatProfileItemText(item);
          const truncatedText = truncateLeafText(fullText, 28);
          const width = leafWidth(truncatedText);
          const x = catX + direction * (CATEGORY_WIDTH / 2 + COLUMN_GAP + width / 2);
          const y = top + LEAF_HEIGHT / 2 + index * ROW_PITCH;
          boxes.push({ x, y, w: width, h: LEAF_HEIGHT });
          leaves.push({
            id: `${listCategory}-${index}`,
            category: listCategory,
            index,
            x: round(x),
            y: round(y),
            catX: round(catX),
            catY: round(catY),
            fullText,
            truncatedText,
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
  }

  return {
    width: Math.ceil(maxX - minX + GRAPH_PADDING * 2),
    height: Math.ceil(maxY - minY + GRAPH_PADDING * 2),
    center: { x: round(centerX + dx), y: round(centerY + dy) },
    categories,
    leaves,
  };
}
