import { describe, expect, it } from "vitest";
import type { WebColorTokens } from "./index.js";
import {
  normalizeAppearancePreference,
  RADIUS,
  RADIUS_CARD,
  webDarkTokens,
  webLightTokens,
} from "./index.js";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [red = 0, green = 0, blue = 0] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("Althius web palette", () => {
  it("carries the manual's dark values", () => {
    expect(webDarkTokens).toMatchObject({
      background: "#131313",
      card: "#212121",
      foreground: "#F4F4F4",
      border: "#353535",
      mutedForeground: "#8E8E8E",
      primary: "#F7054F",
      ring: "#F7054F",
      destructiveFill: "#C0392B",
      warning: "#C79A1F",
    });
  });

  it("carries osso and grafite in the light palette", () => {
    expect(webLightTokens).toMatchObject({
      background: "#F4F4F4",
      foreground: "#131313",
      primary: "#F7054F",
      ring: "#F7054F",
    });
  });

  it("keeps the sidebar dark in the dark theme and light in the light theme", () => {
    expect(webDarkTokens.sidebar).toBe("#131313");
    expect(webDarkTokens.sidebarForeground).toBe("#F4F4F4");
    expect(webLightTokens.sidebarForeground).toBe("#131313");
    expect(luminance(webLightTokens.sidebar)).toBeGreaterThan(
      luminance(webLightTokens.sidebarForeground),
    );
    expect(webLightTokens.sidebar).not.toBe(webLightTokens.background);
  });

  it("keeps buttons and fields square and cards at 16px (Manual v2.0, cap. 11)", () => {
    expect(RADIUS).toBe("0px");
    expect(RADIUS_CARD).toBe("16px");
  });

  it("starts in the dark theme", () => {
    expect(normalizeAppearancePreference(null)).toBe("dark");
    expect(normalizeAppearancePreference("nope")).toBe("dark");
    expect(normalizeAppearancePreference("light")).toBe("light");
  });
});

describe.each([
  ["dark", webDarkTokens],
  ["light", webLightTokens],
] as const)("Althius %s palette contrast", (_name, palette: WebColorTokens) => {
  const pairs: [keyof WebColorTokens, keyof WebColorTokens][] = [
    ["foreground", "background"],
    ["foreground", "card"],
    ["cardForeground", "card"],
    ["popoverForeground", "popover"],
    ["primaryForeground", "primary"],
    ["sidebarForeground", "sidebar"],
    ["sidebarAccentForeground", "sidebarAccent"],
    ["mutedForeground", "background"],
    ["mutedForeground", "card"],
    ["foreground", "panel"],
    ["mutedForeground", "panel"],
    ["link", "background"],
    ["link", "card"],
    ["destructive", "background"],
    ["destructive", "card"],
    ["success", "background"],
    ["success", "card"],
    ["warning", "background"],
    ["destructiveForeground", "destructiveFill"],
  ];

  it.each(pairs)("%s on %s reads at least 4.5:1", (text, surface) => {
    expect(contrast(palette[text], palette[surface])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("derived web surface tokens", () => {
  it("derives panel, raised, and edge from the brand palette", () => {
    expect(webDarkTokens.panel).toBe("#212121");
    expect(webDarkTokens.raised).toBe("#35353566");
    expect(webDarkTokens.edge).toBe("#F4F4F414");
    expect(webLightTokens.panel).toBe("#FFFFFF");
    expect(webLightTokens.raised).toBe("#1313130F");
    expect(webLightTokens.edge).toBe("#13131314");
  });
});
