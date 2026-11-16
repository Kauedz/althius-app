import { parseDoc, plainText } from "./markdown";
import type { DocEntry, DocsLanguage } from "./nav";

export type SearchBlock = {
  section: string;
  page: string;
  pageTitle: string;
  /** The `##` heading this block sits under; empty for the introduction. */
  heading: string;
  headingId: string;
  text: string;
  folded: string;
};

export type SearchHit = {
  block: SearchBlock;
  snippet: string;
  score: number;
};

/** Lower case and without accents, so "configuracoes" finds "Configurações". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** One searchable block per heading of every page. */
export function buildSearchIndex(
  entries: readonly DocEntry[],
  markdownOf: (section: string, page: string) => string | undefined,
  language: DocsLanguage,
): SearchBlock[] {
  const blocks: SearchBlock[] = [];
  for (const { section, page } of entries) {
    const markdown = markdownOf(section.slug, page.slug);
    if (markdown === undefined) continue;
    const parsed = parseDoc(markdown);
    const base = { section: section.slug, page: page.slug, pageTitle: page.title[language] };
    const add = (heading: string, headingId: string, body: string) => {
      const text = plainText(body);
      if (!text && !heading) return;
      blocks.push({
        ...base,
        heading,
        headingId,
        text,
        folded: fold(`${page.title[language]} ${heading} ${text}`),
      });
    };
    add("", "", parsed.lead);
    for (const block of parsed.sections) add(block.title, block.id, block.body);
  }
  return blocks;
}

function terms(query: string): string[] {
  return fold(query)
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 1);
}

function snippetOf(block: SearchBlock, wanted: string[]): string {
  const folded = fold(block.text);
  const at = wanted.map((term) => folded.indexOf(term)).filter((index) => index >= 0);
  const start = Math.max(0, (at.length ? Math.min(...at) : 0) - 40);
  const piece = block.text.slice(start, start + 140).trim();
  return `${start > 0 ? "…" : ""}${piece}${start + 140 < block.text.length ? "…" : ""}`;
}

/** The best blocks for a query: every word must appear, and titles and headings count more than body text. */
export function searchDocs(index: readonly SearchBlock[], query: string, limit = 8): SearchHit[] {
  const wanted = terms(query);
  if (wanted.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const block of index) {
    if (!wanted.every((term) => block.folded.includes(term))) continue;
    const title = fold(block.pageTitle);
    const heading = fold(block.heading);
    let score = 0;
    for (const term of wanted) {
      if (title.includes(term)) score += 10;
      if (heading.includes(term)) score += 6;
      score += Math.min(3, block.folded.split(term).length - 1);
    }
    if (heading === "") score -= 1;
    hits.push({ block, snippet: snippetOf(block, wanted), score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
