import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The words a person reads. Behind-the-scenes names stay behind the scenes, and a quantity is the exact number that was
 * asked for, never "up to". This reads the catalogs (every message the screens can show) in English and Portuguese.
 */
function messages(locale: string): Array<{ id: string; text: string }> {
  const catalog = readFileSync(
    fileURLToPath(new URL(`../locales/${locale}/messages.po`, import.meta.url)),
    "utf8",
  );
  const found: Array<{ id: string; text: string }> = [];
  for (const block of catalog.split("\n\n")) {
    const match = /^msgid "(.*)"\nmsgstr "(.*)"$/m.exec(block);
    if (match?.[1]) found.push({ id: match[1], text: match[2] || match[1] });
  }
  return found;
}

const LOCALES = ["en", "pt-BR"] as const;

/** Suppliers and internals a customer is never shown. Apps a person connects themselves are fine to name. */
const BEHIND_THE_SCENES = /\b(composio|treg|duckduckgo|pipedream|mautrix|unipile)\b/i;
/** Cookie names a person is asked to copy from their own browser; they are not tool ids. */
const BROWSER_COOKIES = /\bli_at\b/g;
/** A tool's id, such as discovery_search: lowercase words joined by underscores. */
const TOOL_ID = /\b[a-z]{2,}(?:_[a-z]{2,})+\b/;
/** "Up to 10 companies", "até 10 empresas": a count the person did not ask for. */
const AT_MOST_QUANTITY =
  /\b(up to|at most|até)\s+(\{\d+\}|\d+)\s+(companies|people|accounts|contacts|credits|empresas|pessoas|contas|contatos|créditos)\b/i;

describe("the words on the screens", () => {
  for (const locale of LOCALES) {
    describe(locale, () => {
      const all = messages(locale);

      it("has messages to read", () => {
        expect(all.length).toBeGreaterThan(1000);
      });

      it("names no supplier or internal", () => {
        const hits = all.filter(({ text }) => BEHIND_THE_SCENES.test(text));
        expect(hits.map(({ text }) => text)).toEqual([]);
      });

      it("shows no tool id", () => {
        const hits = all.filter(({ text }) =>
          TOOL_ID.test(text.replace(/\{[^}]*\}/g, "").replace(BROWSER_COOKIES, "")),
        );
        expect(hits.map(({ text }) => text)).toEqual([]);
      });

      it("states quantities as exact numbers", () => {
        const hits = all.filter(({ text }) => AT_MOST_QUANTITY.test(text));
        expect(hits.map(({ text }) => text)).toEqual([]);
      });
    });
  }

  it("has no empty Portuguese message", () => {
    const catalog = readFileSync(
      fileURLToPath(new URL("../locales/pt-BR/messages.po", import.meta.url)),
      "utf8",
    );
    const empty = catalog
      .split("\n\n")
      .map((block) => /^msgid "(.+)"\nmsgstr ""$/m.exec(block)?.[1])
      .filter(Boolean);
    expect(empty).toEqual([]);
  });
});
