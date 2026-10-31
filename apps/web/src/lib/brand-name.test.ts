import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatter } from "@lingui/format-po";
import { describe, expect, it } from "vitest";

const here = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const read = (relative: string) => readFileSync(here(relative), "utf8");

async function readCatalog(locale: string) {
  const filename = here(`../locales/${locale}/messages.po`);
  return formatter().parse(readFileSync(filename, "utf8"), {
    locale,
    sourceLocale: "en",
    filename,
  });
}

describe("product name", () => {
  it("has no visible Rakazo in the English catalog", async () => {
    // Ids are hashes for most messages, so the source text is what must be checked.
    const mentions = Object.entries(await readCatalog("en"))
      .filter(([id, entry]) => `${id} ${entry.message ?? ""}`.includes("Rakazo"))
      .map(([id]) => id);
    expect(mentions).toEqual([]);
  });

  it.each(readdirSync(here("../locales")))(
    "has no Rakazo in the %s translations",
    async (locale) => {
      const catalog = await readCatalog(locale);
      const mentions = Object.entries(catalog)
        .filter(([, entry]) => (entry.translation ?? "").includes("Rakazo"))
        .map(([id]) => id);
      expect(mentions).toEqual([]);
    },
  );

  it("names the page and the app Althius", () => {
    expect(read("../../index.html")).not.toContain("Rakazo");
    const plugin = read("../pwa/plugin.ts");
    expect(plugin).toContain('name: "Althius"');
    expect(plugin).toContain('short_name: "Althius"');
  });
});
