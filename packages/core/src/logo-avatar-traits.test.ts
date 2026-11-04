import { describe, expect, it } from "vitest";
import { BOT_AVATAR_COLORS, DEFAULT_BOT_AVATAR_COLOR } from "./bot-avatar-colors.js";
import {
  LOGO_AVATAR_LOOP_MS,
  logoAvatarDotColor,
  logoAvatarTraits,
  seededLogoAvatarColor,
} from "./logo-avatar-traits.js";

describe("seeded logo colours", () => {
  it("reproduces a valid colour from a persisted identity across calls and reload data", () => {
    const first = seededLogoAvatarColor("persistent-bot-1");
    expect(first).toMatch(/^#[0-9A-F]{6}$/);
    for (let index = 0; index < 30; index++) {
      const restored = JSON.parse(JSON.stringify({ id: "persistent-bot-1" }));
      expect(seededLogoAvatarColor(restored.id)).toBe(first);
    }
  });

  it("only picks colours from the shared palette, and all of them across a fleet", () => {
    const colors = new Set(
      Array.from({ length: 1000 }, (_, index) => seededLogoAvatarColor(`bot-${index}`)),
    );
    expect(colors).toEqual(new Set(BOT_AVATAR_COLORS));
  });
});

describe("Orbe's dot colour", () => {
  it("draws the brand primary with no saved colour or the default violet", () => {
    expect(logoAvatarTraits("chief").color).toBeNull();
    expect(logoAvatarDotColor("chief", "")).toBeNull();
    expect(logoAvatarDotColor("chief", DEFAULT_BOT_AVATAR_COLOR)).toBeNull();
    expect(logoAvatarDotColor("chief", DEFAULT_BOT_AVATAR_COLOR.toLowerCase())).toBeNull();
    expect(logoAvatarDotColor("chief", "violet")).toBeNull();
  });

  it("keeps any other saved colour, by id or hex", () => {
    expect(logoAvatarTraits("bot-1", "blue").color).toBe("#3B82F6");
    expect(logoAvatarTraits("bot-1", "#10B981").color).toBe("#10B981");
    expect(logoAvatarTraits("bot-1", "#abc").color).toBe("#abc");
  });
});

describe("stable logo avatar traits", () => {
  it("reproduces phase and timing from the same identity", () => {
    const first = logoAvatarTraits("inbox-01");
    for (let index = 0; index < 20; index++) expect(logoAvatarTraits("inbox-01")).toEqual(first);
  });

  it("gives a fleet independent movement clocks that sway both ways", () => {
    const fleet = Array.from({ length: 200 }, (_, index) => logoAvatarTraits(`bot-${index}`));
    expect(new Set(fleet.map((bot) => bot.phase)).size).toBe(200);
    expect(fleet.every((bot) => bot.phase >= 0 && bot.phase < 1)).toBe(true);
    expect(new Set(fleet.map((bot) => bot.side))).toEqual(new Set([1, -1]));
  });

  it("closes every track in the exact common export interval", () => {
    for (const period of Object.values(logoAvatarTraits("bot-1").periods)) {
      expect(LOGO_AVATAR_LOOP_MS % period).toBe(0);
      // Working halves its period for the dot, which must still close the loop.
      expect(LOGO_AVATAR_LOOP_MS % (period / 2)).toBe(0);
    }
  });

  it("keeps movement identity when the saved colour changes", () => {
    const { color: _first, ...first } = logoAvatarTraits("bot-1", "orange");
    const { color: _second, ...second } = logoAvatarTraits("bot-1", "blue");
    expect(first).toEqual(second);
  });
});
