import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BOT_COLOR_LIST, CELESTIAL_BODY_KEYS, DEFAULT_BOT_AVATAR_COLOR } from "@althius/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CelestialBody, celestialDotNeedsRing, strokePath } from "./celestial-body.js";

const css = readFileSync(fileURLToPath(new URL("./celestial-body.css", import.meta.url)), "utf8");
const withoutIds = (html: string) => html.replace(/ id="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "");
const dotOf = (html: string) => html.match(/<circle class="althius-dot"[^>]*>/)?.[0] ?? "";

describe("celestial bodies", () => {
  it.each(CELESTIAL_BODY_KEYS)("draws %s in ink with one dot in the bot's color", (body) => {
    const html = renderToString(<CelestialBody body={body} color="#3B82F6" size={64} />);
    expect(html).toContain(`data-body="${body}"`);
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain("text-foreground");
    expect([...html.matchAll(/class="althius-dot"/g)]).toHaveLength(1);
    expect(dotOf(html)).toContain('fill="#3B82F6"');
    expect(html).not.toContain("celestial-eye");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("<image");
  });

  it("keeps the brand red dot for the default color", () => {
    const html = renderToString(
      <CelestialBody body="earth" color={DEFAULT_BOT_AVATAR_COLOR} size={64} />,
    );
    expect(dotOf(html)).toContain('fill="var(--primary)"');
    expect(dotOf(html)).toContain('stroke="none"');
  });

  it("rings the dot in ink only for colors that melt into a light surface", () => {
    const ringed = BOT_COLOR_LIST.filter(({ hex }) => celestialDotNeedsRing(hex)).map(
      ({ id }) => id,
    );
    expect(ringed).toEqual(["white", "yellow"]);
    expect(
      dotOf(renderToString(<CelestialBody body="earth" color="#FFFFFF" size={32} />)),
    ).toContain('stroke="currentColor"');
    expect(
      dotOf(renderToString(<CelestialBody body="earth" color="#3B82F6" size={32} />)),
    ).toContain('stroke="none"');
  });

  it("gives every body its own drawing", () => {
    const drawings = CELESTIAL_BODY_KEYS.map((body) =>
      withoutIds(renderToString(<CelestialBody body={body} color="#3B82F6" size={64} />)),
    );
    expect(new Set(drawings).size).toBe(CELESTIAL_BODY_KEYS.length);
  });

  it("draws fewer, thicker strokes as the avatar shrinks", () => {
    const strokes = (size: number) =>
      [
        ...renderToString(<CelestialBody body="pocked" color="#3B82F6" size={size} />).matchAll(
          /<path /g,
        ),
      ].length;
    expect(strokes(96)).toBeGreaterThan(strokes(40));
    expect(strokes(40)).toBeGreaterThan(strokes(20));
  });

  it("gives repeated bodies unique clip references", () => {
    const html = renderToString(
      <>
        <CelestialBody body="earth" color="#3B82F6" size={32} />
        <CelestialBody body="earth" color="#3B82F6" size={32} />
      </>,
    );
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  it("smooths a stroke's points into a curve through each of them", () => {
    expect(strokePath("10 10 10 0 0 10")).toBe(
      "M10 10C11.7 10 18.3 8.3 20 10C21.7 11.7 20 18.3 20 20",
    );
    expect(strokePath("0 0 10 0 0 10z").endsWith("Z")).toBe(true);
  });

  it("marks working with a pulsing halo on the dot", () => {
    const idle = renderToString(<CelestialBody body="crater" color="#3B82F6" size={64} />);
    const working = renderToString(
      <CelestialBody body="crater" color="#3B82F6" size={64} working />,
    );
    expect(idle).toContain('data-working="false"');
    expect(working).toContain('data-working="true"');
    expect(working).toContain("althius-dot-halo");
    expect(idle).not.toContain("althius-dot-halo");
    expect(css).toMatch(
      /\[data-working="true"\] \.althius-dot[^{]*\{[^}]*animation: althius-dot-pulse/,
    );
  });

  it("floats only when it is big enough and motion is allowed", () => {
    expect(renderToString(<CelestialBody body="earth" color="#3B82F6" size={64} />)).toContain(
      'data-motion="true"',
    );
    expect(renderToString(<CelestialBody body="earth" color="#3B82F6" size={20} />)).toContain(
      'data-motion="false"',
    );
    expect(
      renderToString(<CelestialBody body="earth" color="#3B82F6" size={64} motion={false} />),
    ).toContain('data-motion="false"');
  });

  it("stops the float and the pulse under reduced motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*althius-celestial-body[^}]*althius-dot[^}]*animation: none/,
    );
  });
});
