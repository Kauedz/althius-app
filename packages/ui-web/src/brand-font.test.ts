import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./styles.css", import.meta.url)), "utf8");
const fontFaces = readFileSync(
  fileURLToPath(new URL("./fonts/source-sans-3.css", import.meta.url)),
  "utf8",
);
const declaration = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1] ?? "";

describe("brand font", () => {
  it("keeps Oswald as the heading (brand) font", () => {
    expect(declaration("--font-heading")).toMatch(/^"Oswald"/);
  });

  it("uses Oswald for running UI text (Manual v2.0, cap. 07)", () => {
    expect(declaration("--font-sans")).toMatch(/^"Oswald"/);
  });

  it("keeps Source Sans 3 only for dense tables, as the approved hybrid concession", () => {
    // Decided with Kauê on 2026-12-07: Oswald everywhere except dense account tables, where the
    // condensed face tires in long rows. The import stays so --font-dense can use it.
    expect(declaration("--font-dense")).toMatch(/^"Source Sans 3"/);
    expect(css).toContain('@import "./fonts/source-sans-3.css";');
    for (const weight of [400, 500, 600]) {
      expect(fontFaces).toContain(`source-sans-3-latin-${weight}-normal.woff2`);
    }
  });

  it("puts titles and brand labels in Oswald", () => {
    expect(css).toMatch(/h1,\s*h2,\s*h3\s*\{\s*font-family: var\(--font-heading\);/);
    expect(css).toMatch(/@utility label-brand \{\s*font-family: var\(--font-heading\);/);
    expect(css).not.toContain("text-brand-gradient");
  });

  it("imports the Oswald weights from the manual", () => {
    for (const weight of [200, 300, 400, 500, 600]) {
      expect(css).toContain(`@import "@fontsource/oswald/${weight}.css";`);
    }
  });

  it("keeps Indie Flower for handwriting only", () => {
    expect(declaration("--font-hand")).toMatch(/^"Indie Flower"/);
    expect(declaration("--font-sans")).not.toContain("Indie Flower");
    expect(declaration("--font-heading")).not.toContain("Indie Flower");
  });
});
