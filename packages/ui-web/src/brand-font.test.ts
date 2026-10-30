import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./styles.css", import.meta.url)), "utf8");
const declaration = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1] ?? "";

describe("brand font", () => {
  it("sets Oswald as the sans and heading font", () => {
    expect(declaration("--font-sans")).toMatch(/^"Oswald"/);
    expect(declaration("--font-heading")).toMatch(/^"Oswald"/);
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
