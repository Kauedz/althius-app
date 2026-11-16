import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { docFileKeys } from "./content";
import { linkTargets, parseDoc, plainText, slugify } from "./markdown";
import { allDocEntries, DOC_SECTIONS, docPath, docsLanguageFor, findDocEntry } from "./nav";
import { buildSearchIndex, fold, searchDocs } from "./search";

const here = dirname(fileURLToPath(import.meta.url));
const read = (language: string, section: string, page: string) =>
  readFileSync(join(here, "content", language, section, `${page}.md`), "utf8");

describe("navigation", () => {
  it("gives every page a unique address and both titles", () => {
    const addresses = allDocEntries().map(({ section, page }) => docPath(section.slug, page.slug));
    expect(new Set(addresses).size).toBe(addresses.length);
    for (const { page } of allDocEntries()) {
      expect(page.title.pt.length).toBeGreaterThan(2);
      expect(page.title.en.length).toBeGreaterThan(2);
      expect(page.summary.pt.length).toBeGreaterThan(10);
    }
  });

  it("has a Portuguese file for every page and no file without a page", () => {
    const files = docFileKeys()
      .filter((key) => key.startsWith("./content/pt/"))
      .sort();
    const expected = allDocEntries()
      .map(({ section, page }) => `./content/pt/${section.slug}/${page.slug}.md`)
      .sort();
    expect(files).toEqual(expected);
  });

  it("only translates pages that exist", () => {
    for (const key of docFileKeys().filter((item) => item.startsWith("./content/en/"))) {
      const [, , , section, file] = key.split("/");
      expect(findDocEntry(section ?? "", (file ?? "").replace(/\.md$/, ""))).toBeDefined();
    }
  });

  it("maps a UI language to a guide language", () => {
    expect(docsLanguageFor("pt-BR")).toBe("pt");
    expect(docsLanguageFor("pt")).toBe("pt");
    expect(docsLanguageFor("ja")).toBe("en");
  });
});

describe("content", () => {
  const pages = allDocEntries().map(({ section, page }) => ({
    id: `${section.slug}/${page.slug}`,
    markdown: read("pt", section.slug, page.slug),
  }));

  it("writes every page with a lead and at least one section", () => {
    for (const { id, markdown } of pages) {
      const parsed = parseDoc(markdown);
      expect(parsed.lead.length, id).toBeGreaterThan(40);
      expect(parsed.sections.length, id).toBeGreaterThan(0);
      for (const section of parsed.sections)
        expect(section.body.length, `${id}#${section.id}`).toBeGreaterThan(10);
    }
  });

  it("links only to pages, headings and routes that exist", () => {
    const known = new Set(
      allDocEntries().map(({ section, page }) => docPath(section.slug, page.slug)),
    );
    for (const { id, markdown } of pages) {
      for (const target of linkTargets(markdown)) {
        if (/^https?:/.test(target)) continue;
        const [path = "", hash] = target.split("#");
        expect(known.has(path), `${id} links to ${target}`).toBe(true);
        if (hash) {
          const [, section = "", page = ""] = path.split("/").slice(1);
          const parsed = parseDoc(read("pt", section, page));
          expect(
            parsed.sections.map((item) => item.id),
            `${id} links to ${target}`,
          ).toContain(hash);
        }
      }
    }
  });

  it("has no unfinished marks", () => {
    for (const { id, markdown } of pages) {
      expect(markdown, id).not.toMatch(/\bTODO\b|\bFIXME\b/);
      expect(markdown, id).not.toMatch(/lorem ipsum/i);
    }
  });

  it("covers every section of the navigation", () => {
    expect(DOC_SECTIONS.length).toBeGreaterThanOrEqual(6);
    for (const section of DOC_SECTIONS) expect(section.pages.length).toBeGreaterThan(0);
  });
});

describe("markdown helpers", () => {
  it("makes anchors without accents", () => {
    expect(slugify("Comitê de compra e enriquecimento")).toBe("comite-de-compra-e-enriquecimento");
    expect(slugify("  Olá, mundo!  ")).toBe("ola-mundo");
  });

  it("splits at ## headings and leaves fenced code alone", () => {
    const parsed = parseDoc(
      "# Título\n\nIntro.\n\n## Um\n\ntexto\n\n```bash\n## não é título\n```\n\n## Dois\n\nmais\n\n## Um\n\nrepetido",
    );
    expect(parsed.lead).toBe("Intro.");
    expect(parsed.sections.map((section) => section.id)).toEqual(["um", "dois", "um-2"]);
    expect(parsed.sections[0]?.body).toContain("## não é título");
  });

  it("strips marks for the search text", () => {
    expect(plainText("**Oi** [link](/docs/a) `x`\n\n- item\n> citação")).toBe(
      "Oi link x item citação",
    );
  });

  it("lists link targets and ignores code", () => {
    expect(linkTargets("[a](/docs/x/y) e `[b](/docs/z)` e [c](https://exemplo.com)")).toEqual([
      "/docs/x/y",
      "https://exemplo.com",
    ]);
  });
});

describe("search", () => {
  const entries = allDocEntries();
  const index = buildSearchIndex(entries, (section, page) => read("pt", section, page), "pt");

  it("finds a page without accents and ranks the title first", () => {
    expect(fold("Configurações")).toBe("configuracoes");
    const hits = searchDocs(index, "configuracoes");
    expect(hits[0]?.block.page).toBe("configuracoes");
  });

  it("requires every word and returns nothing for nonsense", () => {
    expect(searchDocs(index, "qwertyzxcv")).toEqual([]);
    expect(searchDocs(index, "a")).toEqual([]);
    const hits = searchDocs(index, "sequencia aprovar");
    expect(hits.length).toBeGreaterThan(0);
  });

  it("points a hit at its heading", () => {
    const hit = searchDocs(index, "limite mensal de dados")[0];
    expect(hit).toBeDefined();
    expect(hit?.snippet.length).toBeGreaterThan(10);
  });
});
