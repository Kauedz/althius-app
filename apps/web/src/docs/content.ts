import type { DocsLanguage } from "./nav";

/** The guide's pages, one Markdown file each: `content/<language>/<section>/<page>.md`. Loaded when first needed. */
const files = import.meta.glob<string>("./content/*/*/*.md", {
  query: "?raw",
  import: "default",
});

function key(language: DocsLanguage, section: string, page: string): string {
  return `./content/${language}/${section}/${page}.md`;
}

export type LoadedDoc = {
  markdown: string;
  /** The language the text is in: Portuguese when the page has no translation yet. */
  language: DocsLanguage;
};

/** A page in the wanted language, or in Portuguese when it has not been translated yet. */
export async function loadDoc(
  language: DocsLanguage,
  section: string,
  page: string,
): Promise<LoadedDoc | null> {
  for (const candidate of language === "pt" ? (["pt"] as const) : (["en", "pt"] as const)) {
    const load = files[key(candidate, section, page)];
    if (load) return { markdown: await load(), language: candidate };
  }
  return null;
}

/** Every page's text in one language, for the search index. */
export async function loadAllDocs(
  language: DocsLanguage,
  entries: readonly { section: string; page: string }[],
): Promise<Map<string, LoadedDoc>> {
  const loaded = await Promise.all(
    entries.map(async ({ section, page }) => {
      const doc = await loadDoc(language, section, page);
      return doc ? ([`${section}/${page}`, doc] as const) : null;
    }),
  );
  return new Map(loaded.filter((item): item is NonNullable<typeof item> => item !== null));
}

/** The pages that exist as files, for tests that check the navigation against the folder. */
export function docFileKeys(): string[] {
  return Object.keys(files);
}
