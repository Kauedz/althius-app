import { describe, expect, it } from "vitest";
import {
  ORGANIC_AVATAR_HEART_FAMILY,
  ORGANIC_AVATAR_LOOKS,
  organicAvatarSampleIdentity,
} from "./avatar-shape.js";
import {
  CELESTIAL_BODY_KEYS,
  celestialBodyForIdentity,
  celestialBodyForShape,
} from "./celestial-bodies.js";

describe("celestial bodies", () => {
  it("has eight distinct bodies", () => {
    expect(CELESTIAL_BODY_KEYS).toHaveLength(8);
    expect(new Set(CELESTIAL_BODY_KEYS).size).toBe(8);
  });

  it("maps a shape index to a body and wraps past eight", () => {
    expect(celestialBodyForShape(0)).toBe(CELESTIAL_BODY_KEYS[0]);
    expect(celestialBodyForShape(7)).toBe(CELESTIAL_BODY_KEYS[7]);
    expect(celestialBodyForShape(8)).toBe(CELESTIAL_BODY_KEYS[0]);
    expect(celestialBodyForShape(13)).toBe(CELESTIAL_BODY_KEYS[5]);
  });

  it("gives a bot the same body every time", () => {
    expect(celestialBodyForIdentity("bot-1")).toBe(celestialBodyForIdentity("bot-1"));
  });

  it("gives eight distinct bots eight distinct bodies", () => {
    const bodies = ORGANIC_AVATAR_LOOKS.map((family) =>
      celestialBodyForIdentity(organicAvatarSampleIdentity(family)),
    );
    expect(new Set(bodies).size).toBe(8);
  });

  it("covers the old heart family with a real body", () => {
    const heart = celestialBodyForIdentity(
      organicAvatarSampleIdentity(ORGANIC_AVATAR_HEART_FAMILY),
    );
    expect(CELESTIAL_BODY_KEYS).toContain(heart);
  });

  it("keeps as many bodies as organic looks", () => {
    expect(ORGANIC_AVATAR_LOOKS.length).toBe(CELESTIAL_BODY_KEYS.length);
  });
});
