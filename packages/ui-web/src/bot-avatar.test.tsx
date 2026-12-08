import { ACTIVE_RUN_STATUSES } from "@althius/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BOT_AVATAR_COLORS,
  BotAvatar,
  DEFAULT_BOT_AVATAR_COLOR,
  defaultBotAvatarValue,
  parseBotAvatar,
  resolvePersonaColorDef,
} from "./bot-avatar.js";

const stateOf = (html: string) => html.match(/data-state="([^"]+)"/)?.[1];

describe("BotAvatar", () => {
  it("sizes the avatar with an inline style so icon sizing in a button cannot shrink it", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_0" size={26} />);
    expect(html.match(/<svg[^>]*alt-sinal[^>]*>/)?.[0]).toMatch(
      /style="[^"]*width:26px;height:26px/,
    );
  });

  it("draws the Orbe set as Pico", () => {
    const html = renderToString(<BotAvatar color="#3B82F6" avatarSet="althius" identity="orbe" />);
    expect(html).toContain("alt-pico");
    expect(html).not.toContain("alt-sinal");
  });

  it.each([
    ["organic", "#3B82F6", "organic"],
    ["a color only", "#3B82F6", undefined],
    ["shape 0", "#3B82F6::shape_0", "organic"],
    ["shape 5", "#3B82F6::shape_5", "organic"],
    ["shape 7", "#3B82F6::shape_7", "althius"],
    ["a shape beyond the catalog", "#3B82F6::shape_99", "organic"],
  ] as const)("draws %s as Sinal", (_name, color, avatarSet) => {
    const html = renderToString(<BotAvatar color={color} avatarSet={avatarSet} identity="maya" />);
    expect(html).toContain("alt-sinal");
    expect(html).not.toContain("alt-pico");
  });

  it("draws the default color with the primary token", () => {
    const html = renderToString(<BotAvatar color={DEFAULT_BOT_AVATAR_COLOR} identity="maya" />);
    expect(html).toContain("--c:var(--primary)");
  });

  it.each([...ACTIVE_RUN_STATUSES])("shows active run status %s as replying", (status) => {
    expect(stateOf(renderToString(<BotAvatar color="#3B82F6" status={status} />))).toBe(
      "respondendo",
    );
  });

  it("keeps an idle bot idle", () => {
    expect(stateOf(renderToString(<BotAvatar color="#F59E0B" status="idle" />))).toBe("ocioso");
  });

  it("shows a halo around a working Pico avatar", () => {
    const html = renderToString(
      <BotAvatar color="#3B82F6" avatarSet="althius" identity="orbe" status="running" />,
    );
    expect(html).toContain("alt-pico");
    expect(html).toContain("althius-bot-avatar-halo");
    expect(html).toContain('data-working="true"');
  });

  it("shows a halo around a working Sinal avatar", () => {
    const html = renderToString(<BotAvatar color="#3B82F6" identity="maya" status="running" />);
    expect(html).toContain("alt-sinal");
    expect(html).toContain("althius-bot-avatar-halo");
    expect(html).toContain('data-working="true"');
  });

  it("keeps idle drawn avatars halo-free", () => {
    const pico = renderToString(
      <BotAvatar color="#3B82F6" avatarSet="althius" identity="orbe" status="idle" />,
    );
    expect(pico).toContain('data-working="false"');
    expect(pico).not.toContain("althius-bot-avatar-halo");
    const sinal = renderToString(<BotAvatar color="#3B82F6" identity="maya" status="idle" />);
    expect(sinal).toContain('data-working="false"');
    expect(sinal).not.toContain("althius-bot-avatar-halo");
  });

  it("keeps the className on the drawn avatar, not on the halo wrapper", () => {
    const html = renderToString(
      <BotAvatar color="#3B82F6" identity="maya" status="running" className="my-avatar" />,
    );
    expect(html.match(/<svg[^>]*alt-sinal[^>]*>/)?.[0]).toContain("my-avatar");
    expect(html.match(/<div[^>]*althius-bot-avatar[^>]*>/)?.[0]).not.toContain("my-avatar");
  });

  it("passes the live activity to Sinal", () => {
    expect(stateOf(renderToString(<BotAvatar color="#3B82F6" activity="error" />))).toBe("erro");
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

  it("resolves explicit colors", () => {
    expect(resolvePersonaColorDef("bot", "#10B981").hex.toLowerCase()).toBe("#10b981");
    expect(resolvePersonaColorDef("bot", "#fff").hex).toBe("#fff");
    expect(BOT_AVATAR_COLORS.length).toBeGreaterThan(0);
  });

  it("falls back to the identity palette for invalid custom hex", () => {
    expect(resolvePersonaColorDef("bot", "#zzzzzz")).toEqual(resolvePersonaColorDef("bot"));
    expect(resolvePersonaColorDef("bot", "#ggg")).toEqual(resolvePersonaColorDef("bot"));
  });

  it("renders uploaded images without a drawn avatar", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" identity="maya" size={32} />,
    );
    expect(html).toContain("<img");
    expect(html).not.toContain("alt-av");
  });

  it("keeps a working photo ring outside the clipped image and uses the status token", () => {
    const html = renderToString(
      <BotAvatar color="data:image/png;base64,abc" identity="maya" size={32} status="running" />,
    );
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

  it("restores a plain color instead of a pinned shape", () => {
    expect(defaultBotAvatarValue(`${DEFAULT_BOT_AVATAR_COLOR}::shape_3`)).toBe(
      DEFAULT_BOT_AVATAR_COLOR,
    );
    expect(defaultBotAvatarValue("#EAB308::shape_1")).toBe("#EAB308");
    expect(defaultBotAvatarValue("#abc::shape_2")).toBe("#abc");
    expect(defaultBotAvatarValue("data:image/png;base64,abc")).toBe(DEFAULT_BOT_AVATAR_COLOR);
    expect(defaultBotAvatarValue("#zzzzzz::shape_1")).toBe(DEFAULT_BOT_AVATAR_COLOR);
    expect(defaultBotAvatarValue("")).toBe(DEFAULT_BOT_AVATAR_COLOR);
  });
});
