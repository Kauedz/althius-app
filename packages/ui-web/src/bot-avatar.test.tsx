import {
  ACTIVE_RUN_STATUSES,
  CELESTIAL_BODY_KEYS,
  celestialBodyForIdentity,
  celestialBodyForShape,
  ORGANIC_AVATAR_LOOKS,
  organicAvatarSampleIdentity,
} from "@althius/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BOT_AVATAR_COLORS,
  BotAvatar,
  BotShapePreview,
  DEFAULT_BOT_AVATAR_COLOR,
  defaultBotAvatarValue,
  parseBotAvatar,
  resolvePersonaColorDef,
} from "./bot-avatar.js";

const bodyOf = (html: string) => html.match(/data-body="([^"]+)"/)?.[1];

describe("BotAvatar", () => {
  it("renders distinct SVG gradient IDs for concurrent working avatars", () => {
    const html = renderToString(
      <div>
        <BotAvatar color="#8B5CF6::shape_0" status="running" />
        <BotAvatar color="#10B981::shape_1" status="running" />
      </div>,
    );

    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(html).toContain(`url(#${id})`);
  });

  // Button sizes any SVG without a size class, which beats width/height attributes but not inline styles.
  it("sizes the body with an inline style so icon sizing in a button cannot shrink it", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_0" size={26} />);
    const body = html.match(/<svg[^>]*althius-celestial[^>]*>/)?.[0];
    expect(body).toMatch(/style="[^"]*width:26px;height:26px/);
  });

  it.each([...ACTIVE_RUN_STATUSES])("marks active run status %s as working", (status) => {
    const html = renderToString(<BotAvatar color="#3B82F6" status={status} />);
    expect(html).toContain("<svg");
    expect(html).toContain('data-working="true"');
  });

  it("keeps working attribute false when idle", () => {
    const html = renderToString(<BotAvatar color="#F59E0B" status="idle" />);
    expect(html).toContain('data-working="false"');
  });

  it("renders distinct bodies for bots whose ids pick different looks", () => {
    const [first, second] = ORGANIC_AVATAR_LOOKS.map(organicAvatarSampleIdentity);
    const one = renderToString(<BotAvatar color={DEFAULT_BOT_AVATAR_COLOR} identity={first} />);
    const two = renderToString(<BotAvatar color={DEFAULT_BOT_AVATAR_COLOR} identity={second} />);
    expect(bodyOf(one)).not.toBe(bodyOf(two));
  });

  it("parses shape indexes from encoded color values", () => {
    const parsed = parseBotAvatar(`${DEFAULT_BOT_AVATAR_COLOR}::shape_3`);
    expect(parsed.color).toBe(DEFAULT_BOT_AVATAR_COLOR);
    expect(parsed.shapeIndex).toBe(3);
    expect(parsed.isImage).toBe(false);
  });

  it("normalizes malformed shape suffixes to shape 0", () => {
    expect(parseBotAvatar(`${DEFAULT_BOT_AVATAR_COLOR}::shape_-1`).shapeIndex).toBe(0);
    expect(parseBotAvatar(`${DEFAULT_BOT_AVATAR_COLOR}::shape_3junk`).shapeIndex).toBe(0);
    expect(parseBotAvatar(`${DEFAULT_BOT_AVATAR_COLOR}::shape_`).shapeIndex).toBe(0);
  });

  it("resolves explicit colors and shapes", () => {
    expect(resolvePersonaColorDef("bot", "#10B981").hex.toLowerCase()).toBe("#10b981");
    expect(resolvePersonaColorDef("bot", "#fff").hex).toBe("#fff");
    expect(BOT_AVATAR_COLORS.length).toBeGreaterThan(0);
  });

  it("falls back to the identity palette for invalid custom hex", () => {
    expect(resolvePersonaColorDef("bot", "#zzzzzz")).toEqual(resolvePersonaColorDef("bot"));
    expect(resolvePersonaColorDef("bot", "#ggg")).toEqual(resolvePersonaColorDef("bot"));
  });

  it("renders uploaded images without a celestial body", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" identity="maya" size={32} />,
    );
    expect(html).toContain("<img");
    expect(html).not.toContain("<path");
    expect(html).not.toContain("data-body");
  });

  it("keeps a working photo ring outside the clipped image and uses the status token", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" identity="maya" size={32} status="running" />,
    );
    expect(html).toContain('class="althius-bot-avatar relative shrink-0 select-none"');
    expect(html).toContain("althius-bot-avatar-picture");
    expect(html).toContain("althius-bot-avatar-ring-working");
    expect(html).toContain("stroke-status-working");
    expect(html).toContain('data-working="true"');
    expect(html.indexOf("althius-bot-avatar-picture")).toBeLessThan(
      html.indexOf("althius-bot-avatar-ring"),
    );
  });

  it("keeps idle photo avatars ring-free", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" identity="maya" size={32} status="idle" />,
    );
    expect(html).toContain("althius-bot-avatar-picture");
    expect(html).toContain('data-working="false"');
    expect(html).not.toContain("althius-bot-avatar-ring");
  });

  it("does not treat arbitrary http(s) color values as remote images", () => {
    const parsed = parseBotAvatar("https://evil.example/track.png");
    expect(parsed.isImage).toBe(false);
    expect(parsed.imageUrl).toBeUndefined();
    const html = renderToString(
      <BotAvatar color="https://evil.example/track.png" identity="maya" size={32} />,
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("evil.example");
  });

  it("lets a working body bob while motion is allowed", () => {
    const html = renderToString(
      <BotAvatar color="#8B5CF6::shape_0" identity="maya" size={32} status="running" />,
    );
    expect(html).toContain('data-working="true"');
    expect(html).toContain('data-motion="true"');
  });

  it("draws the body a shape index names", () => {
    for (const index of CELESTIAL_BODY_KEYS.keys()) {
      const html = renderToString(<BotAvatar color={`#3B82F6::shape_${index}`} identity="maya" />);
      expect(bodyOf(html)).toBe(CELESTIAL_BODY_KEYS[index]);
    }
  });

  it("draws a body for a color-only bot from its id, the same way every time", () => {
    const first = renderToString(<BotAvatar color="#3B82F6" identity="bot-1" />);
    const again = renderToString(<BotAvatar color="#3B82F6" identity="bot-1" />);
    expect(bodyOf(first)).toBe(celestialBodyForIdentity("bot-1"));
    expect(bodyOf(again)).toBe(bodyOf(first));
  });

  it("still draws a body for a saved shape beyond the catalog", () => {
    const html = renderToString(<BotAvatar color="#3B82F6::shape_9" identity="maya" />);
    expect(bodyOf(html)).toBe(celestialBodyForShape(9));
  });

  it("restores a plain color that draws the id's body instead of a pinned shape", () => {
    expect(defaultBotAvatarValue(`${DEFAULT_BOT_AVATAR_COLOR}::shape_3`)).toBe(
      DEFAULT_BOT_AVATAR_COLOR,
    );
    expect(defaultBotAvatarValue("#EAB308::shape_1")).toBe("#EAB308");
    expect(defaultBotAvatarValue("#abc::shape_2")).toBe("#abc");
    expect(defaultBotAvatarValue("#fff")).toBe("#fff");
    expect(defaultBotAvatarValue("data:image/png;base64,abc")).toBe(DEFAULT_BOT_AVATAR_COLOR);
    expect(defaultBotAvatarValue("#zzzzzz::shape_1")).toBe(DEFAULT_BOT_AVATAR_COLOR);
    expect(defaultBotAvatarValue("")).toBe(DEFAULT_BOT_AVATAR_COLOR);

    const restored = renderToString(
      <BotAvatar
        color={defaultBotAvatarValue(`${DEFAULT_BOT_AVATAR_COLOR}::shape_4`)}
        identity="maya"
      />,
    );
    const shaped = renderToString(
      <BotAvatar color={`${DEFAULT_BOT_AVATAR_COLOR}::shape_4`} identity="maya" />,
    );
    expect(bodyOf(restored)).toBe(celestialBodyForIdentity("maya"));
    expect(bodyOf(shaped)).toBe(celestialBodyForShape(4));
  });

  it("exposes shape picker name and pressed state", () => {
    const html = renderToString(
      <BotShapePreview shapeIndex={0} color="#8B5CF6" selected onClick={() => undefined} />,
    );
    expect(html).toContain(`aria-label="${CELESTIAL_BODY_KEYS[0]}"`);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("focus-visible:ring-2");
    expect(bodyOf(html)).toBe(CELESTIAL_BODY_KEYS[0]);
  });

  it("previews the id's body when no studio shape is given", () => {
    const html = renderToString(
      <BotShapePreview identity="maya" label="Shape 1" color="#8B5CF6" selected={false} />,
    );
    expect(html).toContain('aria-label="Shape 1"');
    expect(bodyOf(html)).toBe(celestialBodyForIdentity("maya"));
  });

  it("draws every plain-color bot as a scribbled planet with one dot", () => {
    const html = renderToString(<BotAvatar color={DEFAULT_BOT_AVATAR_COLOR} identity="maya" />);
    expect([...html.matchAll(/class="althius-dot"/g)]).toHaveLength(1);
    expect(html).not.toContain("althius-organic-avatar");
  });

  it("keeps uploaded images", () => {
    const html = renderToString(<BotAvatar color="data:image/png;base64,abc" identity="maya" />);
    expect(html).toContain("<img");
    expect(html).not.toContain("data-body");
  });

  it("colors the dot with the resolved palette color when the custom color is invalid", () => {
    // An id whose palette color is not the default one, which keeps the brand red dot.
    const identity = ["maya", "ada", "bot-1", "bot-2", "bot-3"].find(
      (id) => resolvePersonaColorDef(id).hex !== DEFAULT_BOT_AVATAR_COLOR,
    )!;
    const fallback = resolvePersonaColorDef(identity, "#zzzzzz");
    const html = renderToString(<BotAvatar color="#zzzzzz" identity={identity} />);
    expect(html).toMatch(new RegExp(`class="althius-dot"[^>]*fill="${fallback.hex}"`));
    expect(html).not.toContain("#zzzzzz");
  });
});
