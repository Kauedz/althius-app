import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./styles.css", import.meta.url)), "utf8");
const fontFaces = readFileSync(
  fileURLToPath(new URL("./fonts/geist-sans.css", import.meta.url)),
  "utf8",
);
const declaration = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1] ?? "";

describe("brand font", () => {
  it("keeps Oswald as the heading (brand) font", () => {
    expect(declaration("--font-heading")).toMatch(/^"Oswald"/);
  });

  it("uses a neutral, self-hosted sans for running UI text", () => {
    expect(declaration("--font-sans")).toMatch(/^"Geist Sans"/);
    expect(css).toContain('@import "./fonts/geist-sans.css";');
    for (const weight of [400, 500, 600]) {
      expect(fontFaces).toContain(`geist-sans-latin-${weight}-normal.woff2`);
    }
  });

  it("puts titles, brand labels and the gradient title in Oswald", () => {
    expect(css).toMatch(/h1,\s*h2,\s*h3\s*\{\s*font-family: var\(--font-heading\);/);
    expect(css).toMatch(/@utility label-brand \{\s*font-family: var\(--font-heading\);/);
    expect(css).toMatch(/@utility text-brand-gradient \{\s*font-family: var\(--font-heading\);/);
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
