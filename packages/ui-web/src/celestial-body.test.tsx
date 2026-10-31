import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BOT_COLOR_LIST, CELESTIAL_BODY_KEYS, contrastRatio, logoAvatarPaint } from "@rakazo/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CelestialBody, celestialEyeInk } from "./celestial-body.js";

const css = readFileSync(fileURLToPath(new URL("./celestial-body.css", import.meta.url)), "utf8");
const withoutIds = (html: string) => html.replace(/ id="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "");

describe("celestial bodies", () => {
  it.each(CELESTIAL_BODY_KEYS)("draws %s with two eyes and the chosen color", (body) => {
    const color = "#3B82F6";
    const html = renderToString(<CelestialBody body={body} color={color} size={64} />);
    expect(html).toContain(`data-body="${body}"`);
    expect([...html.matchAll(/class="celestial-eye"/g)]).toHaveLength(2);
    expect(html.toLowerCase()).toContain(logoAvatarPaint(color).base);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("<image");
  });

  it("gives every body its own silhouette", () => {
    const drawings = CELESTIAL_BODY_KEYS.map((body) =>
      withoutIds(renderToString(<CelestialBody body={body} color="#3B82F6" size={64} />)),
    );
    expect(new Set(drawings).size).toBe(CELESTIAL_BODY_KEYS.length);
  });

  it("gives repeated bodies unique gradient references", () => {
    const html = renderToString(
      <>
        <CelestialBody body="sun" color="#3B82F6" size={32} />
        <CelestialBody body="sun" color="#3B82F6" size={32} />
      </>,
    );
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps eyes readable on every bot color", () => {
    for (const { hex } of BOT_COLOR_LIST) {
      expect(contrastRatio(hex, celestialEyeInk(hex)), hex).toBeGreaterThanOrEqual(3.5);
    }
  });

  it("marks working with a glow", () => {
    const idle = renderToString(<CelestialBody body="moon" color="#3B82F6" size={64} />);
    const working = renderToString(<CelestialBody body="moon" color="#3B82F6" size={64} working />);
    expect(idle).toContain('data-working="false"');
    expect(working).toContain('data-working="true"');
    expect(working).toContain("drop-shadow");
    expect(idle).not.toContain("drop-shadow");
  });

  it("floats only when it is big enough and motion is allowed", () => {
    expect(renderToString(<CelestialBody body="sun" color="#3B82F6" size={64} />)).toContain(
      'data-motion="true"',
    );
    expect(renderToString(<CelestialBody body="sun" color="#3B82F6" size={20} />)).toContain(
      'data-motion="false"',
    );
    expect(
      renderToString(<CelestialBody body="sun" color="#3B82F6" size={64} motion={false} />),
    ).toContain('data-motion="false"');
  });

  it("stops the float under reduced motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*althius-celestial-body[^}]*animation: none/,
    );
  });
});
