import { describe, expect, it } from "vitest";
import {
  LOGO_AVATAR_DOT,
  LOGO_AVATAR_DRAWING,
  logoAvatarDot,
  logoAvatarTier,
} from "./logo-avatar-art.js";

const numbers = (d: string) => (d.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);

/** Every absolute point the path visits, walking its relative segments. */
function points(d: string): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([MmCcLlZz])([^MmCcLlZz]*)/g)) {
    const values = numbers(args ?? "");
    if (command === "M") {
      [x, y] = [values[0]!, values[1]!];
      out.push([x, y]);
    } else if (command === "l" || command === "c") {
      const step = command === "l" ? 2 : 6;
      for (let index = 0; index + step <= values.length; index += step) {
        x += values[index + step - 2]!;
        y += values[index + step - 1]!;
        out.push([x, y]);
      }
    }
  }
  return out;
}

describe("Orbe's traced astronaut", () => {
  it.each(["lg", "md", "sm"] as const)("keeps the %s tracing closed and inside the box", (tier) => {
    const d = LOGO_AVATAR_DRAWING[tier];
    expect(d).toMatch(/^M/);
    expect(d.match(/M/g)?.length).toBe(d.match(/z/g)?.length);
    expect(d).not.toMatch(/[^MmCcLlz\d .-]/);
    for (const [x, y] of points(d)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
  });

  it("uses simpler tracings at smaller sizes", () => {
    expect(LOGO_AVATAR_DRAWING.lg.length).toBeGreaterThan(LOGO_AVATAR_DRAWING.md.length);
    expect(LOGO_AVATAR_DRAWING.md.length).toBeGreaterThan(LOGO_AVATAR_DRAWING.sm.length);
    expect(logoAvatarTier(96)).toBe("lg");
    expect(logoAvatarTier(64)).toBe("lg");
    expect(logoAvatarTier(38)).toBe("md");
    expect(logoAvatarTier(32)).toBe("md");
    expect(logoAvatarTier(24)).toBe("sm");
  });

  it("puts the dot on the chest and grows it so it reads at small sizes", () => {
    expect(logoAvatarDot(96)).toMatchObject({ ...LOGO_AVATAR_DOT, r: LOGO_AVATAR_DOT.r });
    expect(logoAvatarDot(38).r).toBeGreaterThan(LOGO_AVATAR_DOT.r);
    expect(logoAvatarDot(20).r).toBeGreaterThan(logoAvatarDot(38).r);
    expect(logoAvatarDot(20).ring).toBeGreaterThan(logoAvatarDot(96).ring);
  });
});
