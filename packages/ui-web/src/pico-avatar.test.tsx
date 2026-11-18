import { BOT_COLOR_LIST, DEFAULT_BOT_AVATAR_COLOR } from "@althius/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PicoAvatar } from "./pico-avatar.js";

const html = (props: Parameters<typeof PicoAvatar>[0]) => renderToString(<PicoAvatar {...props} />);

describe("PicoAvatar", () => {
  it.each([undefined, DEFAULT_BOT_AVATAR_COLOR, DEFAULT_BOT_AVATAR_COLOR.toLowerCase()])(
    "draws the logo for color %s",
    (color) => {
      const out = html({ color });
      expect(out).toContain("--body:var(--foreground)");
      expect(out).toContain("--eye:var(--background)");
      expect(out).toContain("--dot:var(--primary)");
    },
  );

  it("paints a colored bot in its color with its eye color", () => {
    const blue = BOT_COLOR_LIST.find((c) => c.hex !== DEFAULT_BOT_AVATAR_COLOR && c.eyeColor)!;
    const out = html({ color: blue.hex });
    expect(out).toContain(`--body:${blue.hex}`);
    expect(out).toContain(`--eye:${blue.eyeColor}`);
    expect(out).toContain("--dot:var(--foreground)");
  });

  it.each([
    [16, "xs"],
    [24, "sm"],
    [32, "md"],
    [48, "lg"],
    [120, "lg"],
  ])("uses tier for %ipx", (size, tier) => {
    expect(html({ size })).toContain(`data-tier="${tier}"`);
  });

  it("only moves from 24px and when motion is on", () => {
    expect(html({ size: 23 })).toContain('data-motion="false"');
    expect(html({ size: 24 })).toContain('data-motion="true"');
    expect(html({ size: 48, motion: false })).toContain('data-motion="false"');
  });

  it("adds satellites only at md and lg", () => {
    expect(html({ size: 24 })).not.toContain('class="mini"');
    expect(html({ size: 32 })).toContain('class="mini"');
  });

  it("is an image with a label and decorative without one", () => {
    expect(html({ label: "Orbe" })).toMatch(
      /role="img"[^>]*aria-label="Orbe"|aria-label="Orbe"[^>]*role="img"/,
    );
    expect(html({})).toContain('aria-hidden="true"');
  });

  it("maps activity to a visual state and honors a forced state", () => {
    expect(html({ activity: "thinking" })).toContain('data-state="pensando"');
    expect(html({ activity: "idle", state: "sucesso" })).toContain('data-state="sucesso"');
  });

  it("uses flat fills only", () => {
    expect(html({ color: "#3B82F6" })).not.toMatch(/Gradient|filter/);
  });
});
