export type DocSectionBlock = {
  /** Anchor for the heading, such as `como-funciona`. */
  id: string;
  title: string;
  /** The Markdown under the heading, up to the next `##` heading. */
  body: string;
};

export type ParsedDoc = {
  /** The Markdown before the first `##` heading: the short introduction. */
  lead: string;
  sections: DocSectionBlock[];
};

/** A heading's anchor: lower case, without accents, words joined by hyphens. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Splits a page at its `##` headings, leaving headings inside code fences alone. */
export function parseDoc(markdown: string): ParsedDoc {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const lead: string[] = [];
  const sections: { title: string; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const marker = /^(\s*)(`{3,}|~{3,})/.exec(line)?.[2];
    if (marker) {
      if (fence === null) fence = marker[0] ?? null;
      else if (marker.startsWith(fence)) fence = null;
    }
    const heading = fence === null ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (heading) {
      sections.push({ title: heading[1] ?? "", lines: [] });
      continue;
    }
    // The page title comes from the navigation, so a leading `# Title` line is dropped.
    if (fence === null && /^#\s+/.test(line) && sections.length === 0) continue;
    (sections.at(-1)?.lines ?? lead).push(line);
  }
  const used = new Map<string, number>();
  return {
    lead: lead.join("\n").trim(),
    sections: sections.map((section) => {
      const base = slugify(section.title) || "secao";
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      return {
        id: count === 0 ? base : `${base}-${count + 1}`,
        title: section.title,
        body: section.lines.join("\n").trim(),
      };
    }),
  };
}

/** The text a reader sees, without Markdown marks, for the search index. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Targets of the links written as `[text](target)` in a page, for checking that none is broken. */
export function linkTargets(markdown: string): string[] {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  return [...withoutCode.matchAll(/\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((match) => match[1] ?? "");
}
