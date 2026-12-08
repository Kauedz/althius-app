import { describe, expect, it } from "vitest";
import {
  BOT_COLOR_LIST,
  chatUserBubbleColors,
  contrastRatio,
  resolvePersonaColorDef,
} from "./bot-avatar-colors.js";

describe("persona avatar colors", () => {
  it("keeps the manual palette's eye colors (bone and grey read dark-on-light)", () => {
    expect(resolvePersonaColorDef("preview", "#F4F4F4").eyeColor).toBe("#141414");
    expect(resolvePersonaColorDef("preview", "#C1C1C1").eyeColor).toBe("#141414");
    expect(resolvePersonaColorDef("preview", "#F7054F").eyeColor).toBe("#FFFFFF");
  });
});

describe("chatUserBubbleColors", () => {
  it("wears the bot's color under readable text", () => {
    const ember = chatUserBubbleColors("#FF4F2C::shape_2", "bot-1");
    expect(ember?.foreground).toBe("#FFFFFF");
    expect(contrastRatio(ember!.background, ember!.foreground)).toBeGreaterThanOrEqual(4.5);
    expect(chatUserBubbleColors("#353535", "bot-1")).toEqual({
      background: "#353535",
      foreground: "#FFFFFF",
    });
  });

  it.each(BOT_COLOR_LIST.filter((color) => color.id !== "bone"))(
    "keeps $name body text at AA contrast",
    ({ hex }) => {
      const bubble = chatUserBubbleColors(hex, "bot-1");
      expect(bubble).toBeDefined();
      expect(bubble!.foreground).toBe("#FFFFFF");
      expect(contrastRatio(bubble!.background, bubble!.foreground)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("deepens a custom purple for readable white text", () => {
    const bubble = chatUserBubbleColors("#A855F7", "bot-1")!;
    expect(bubble.foreground).toBe("#FFFFFF");
    expect(bubble.background).not.toBe("#A855F7");
    expect(contrastRatio(bubble.background, bubble.foreground)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the neutral bubble for a photo or the bone bot", () => {
    expect(chatUserBubbleColors("data:image/png;base64,AAAA", "bot-1")).toBeUndefined();
    expect(chatUserBubbleColors("#F4F4F4", "bot-1")).toBeUndefined();
    // A legacy white the migration has not rewritten yet is bone too.
    expect(chatUserBubbleColors("#FFFFFF", "bot-1")).toBeUndefined();
  });
});
