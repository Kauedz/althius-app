import { DEFAULT_BOT_AVATAR_COLOR } from "@althius/core";
import { describe, expect, it } from "vitest";
import { avatarNeedsInkRing, isDefaultAvatarColor } from "./avatar-paint.js";

describe("avatar paint", () => {
  it("recognizes the default color regardless of case", () => {
    expect(isDefaultAvatarColor(DEFAULT_BOT_AVATAR_COLOR)).toBe(true);
    expect(isDefaultAvatarColor(DEFAULT_BOT_AVATAR_COLOR.toLowerCase())).toBe(true);
    expect(isDefaultAvatarColor("#3B82F6")).toBe(false);
    expect(isDefaultAvatarColor(undefined)).toBe(false);
  });

  it("outlines only pale colors", () => {
    expect(avatarNeedsInkRing("#FFFFFF")).toBe(true);
    expect(avatarNeedsInkRing("#3B82F6")).toBe(false);
  });
});
