import { describe, expect, it } from "vitest";
import type { LogoAvatarActivity } from "./logo-avatar-activity.js";
import {
  LOGO_AVATAR_ERROR_INK,
  LOGO_AVATAR_STILL_HALO,
  logoAvatarDelay,
  logoAvatarFrame,
  logoAvatarMode,
} from "./logo-avatar-motion.js";
import { logoAvatarTraits } from "./logo-avatar-traits.js";

const activities: LogoAvatarActivity[] = [
  "idle",
  "working",
  "reading",
  "writing",
  "thinking",
  "computer",
  "waiting",
  "error",
];
const traits = logoAvatarTraits("sampler-proof");
const at = (activity: LogoAvatarActivity, fraction: number) =>
  logoAvatarFrame(
    activity,
    traits,
    24000 + logoAvatarDelay(activity, traits) + traits.periods[activity] * fraction,
  );

describe("native-safe logo motion", () => {
  it("groups activities into idle, working, waiting and error", () => {
    expect(activities.map(logoAvatarMode)).toEqual([
      "idle",
      "working",
      "working",
      "working",
      "working",
      "working",
      "waiting",
      "error",
    ]);
  });

  it("closes every numeric track at the exact 24-second export boundary across identities", () => {
    for (let id = 0; id < 40; id++)
      for (const activity of activities) {
        const identity = logoAvatarTraits(`native-${id}`);
        for (const time of [0, 40, 231, 1111, 4187, 7933, 17117, 23999]) {
          const first = logoAvatarFrame(activity, identity, time);
          const next = logoAvatarFrame(activity, identity, time + 24000);
          for (const key of Object.keys(first) as (keyof typeof first)[])
            expect(next[key]).toBeCloseTo(first[key], 8);
        }
      }
  });

  it("keeps own-loop and export velocities continuous", () => {
    for (const activity of activities) {
      const period = traits.periods[activity];
      const delay = logoAvatarDelay(activity, traits);
      for (const boundary of [2 * period + delay, 24000]) {
        const before = logoAvatarFrame(activity, traits, boundary - 0.05);
        const seam = logoAvatarFrame(activity, traits, boundary);
        const after = logoAvatarFrame(activity, traits, boundary + 0.05);
        for (const key of Object.keys(seam) as (keyof typeof seam)[]) {
          const left = (seam[key] - before[key]) / 0.05;
          const right = (after[key] - seam[key]) / 0.05;
          expect(Math.abs(right - left), `${activity}:${key}`).toBeLessThan(0.004);
        }
      }
    }
  });

  it("floats and sways while idle, with no pulse", () => {
    expect(at("idle", 0.125).y).toBeCloseTo(-2.4);
    expect(Math.abs(at("idle", 0.25).rotate)).toBeCloseTo(3);
    expect(Math.abs(at("idle", 0.25).x)).toBeCloseTo(1.2);
    expect(Math.sign(at("idle", 0.25).rotate)).toBe(traits.side);
    for (const fraction of [0, 0.2, 0.5, 0.8]) {
      expect(at("idle", fraction)).toMatchObject({ dotScale: 1, haloOpacity: 0, ink: 1 });
    }
  });

  it("bobs once and pulses the dot twice per period while working", () => {
    expect(at("reading", 0.5).y).toBeCloseTo(-2);
    expect(at("reading", 0.25).dotScale).toBeCloseTo(1.18);
    expect(at("reading", 0.75).dotScale).toBeCloseTo(1.18);
    expect(at("reading", 0.5).dotScale).toBeCloseTo(1);
    expect(at("writing", 0.25).haloOpacity).toBeCloseTo(0.32);
    expect(at("computer", 0.25).rotate).toBe(0);
  });

  it("pulses slowly in place while waiting for the user", () => {
    expect(at("waiting", 0.5).dotScale).toBeCloseTo(1.18);
    expect(at("waiting", 0.25).dotScale).toBeLessThan(1.18);
    for (const fraction of [0, 0.3, 0.5]) expect(at("waiting", fraction).y).toBe(0);
  });

  it("dims a failed run and holds it still", () => {
    for (const fraction of [0, 0.3, 0.7])
      expect(at("error", fraction)).toEqual({
        x: 0,
        y: 0,
        rotate: 0,
        dotScale: 1,
        haloScale: 1,
        haloOpacity: 0,
        ink: LOGO_AVATAR_ERROR_INK,
      });
  });

  it("holds the neutral pose for reduced motion at any elapsed time", () => {
    for (const activity of activities)
      for (const time of [0, 777, 11589, 23999]) {
        const frame = logoAvatarFrame(activity, traits, time, true);
        expect(frame).toMatchObject({ x: 0, y: 0, rotate: 0, dotScale: 1, haloScale: 1 });
        const mode = logoAvatarMode(activity);
        expect(frame.haloOpacity).toBe(
          mode === "working" || mode === "waiting" ? LOGO_AVATAR_STILL_HALO : 0,
        );
      }
  });
});
