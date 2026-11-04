import type { LogoAvatarActivity } from "./logo-avatar-activity.js";
import type { logoAvatarTraits } from "./logo-avatar-traits.js";

type Track = readonly (readonly [number, number])[];
export type LogoAvatarTraits = ReturnType<typeof logoAvatarTraits>;
export type LogoAvatarMode = "idle" | "working" | "waiting" | "error";
export interface LogoAvatarFrame {
  /** Drift across, in 100-unit box units, mirrored by the identity's side. */
  x: number;
  /** Float up and down, in box units. */
  y: number;
  /** Tilt in degrees around the astronaut's middle. */
  rotate: number;
  dotScale: number;
  haloScale: number;
  haloOpacity: number;
  /** Ink opacity; a failed run dims the drawing. */
  ink: number;
}

/** Where the astronaut tilts around, in box units. */
export const LOGO_AVATAR_PIVOT = { x: 50, y: 52 } as const;
/** Halo opacity when motion is off, so a working bot still reads as working. */
export const LOGO_AVATAR_STILL_HALO = 0.28;
export const LOGO_AVATAR_ERROR_INK = 0.45;

/** Immutable authored tracks reused on the UI thread; no per-frame array allocation. */
export const LOGO_AVATAR_MOTION_TRACKS = {
  /** Idle: four slow bobs per loop. */
  floatY: [
    [0, 0],
    [0.125, -2.4],
    [0.25, 0],
    [0.375, -2.4],
    [0.5, 0],
    [0.625, -2.4],
    [0.75, 0],
    [0.875, -2.4],
    [1, 0],
  ],
  /** Idle: one weightless sway per loop. */
  driftX: [
    [0, 0],
    [0.25, 1.2],
    [0.5, 0],
    [0.75, -1.2],
    [1, 0],
  ],
  tilt: [
    [0, 0],
    [0.25, 3],
    [0.5, 0],
    [0.75, -3],
    [1, 0],
  ],
  /** Working: a quicker bob, once per period. */
  bob: [
    [0, 0],
    [0.5, -2],
    [1, 0],
  ],
  /** The dot pulse and its halo. Working runs it twice per period, waiting once. */
  pulse: [
    [0, 1],
    [0.5, 1.18],
    [1, 1],
  ],
  halo: [
    [0, 0.6],
    [0.5, 1],
    [1, 0.6],
  ],
  haloOpacity: [
    [0, 0],
    [0.5, 0.32],
    [1, 0],
  ],
} as const satisfies Record<string, Track>;

/** CSS `cubic-bezier(0.45, 0, 0.25, 1)` between keyframes, by bezier inversion. */
function ease(value: number): number {
  "worklet";
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let index = 0; index < 20; index++) {
    const t = (low + high) / 2;
    const x = 3 * (1 - t) ** 2 * t * 0.45 + 3 * (1 - t) * t ** 2 * 0.25 + t ** 3;
    if (x < value) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return 3 * (1 - t) * t ** 2 + t ** 3;
}

function sample(track: Track, progress: number): number {
  "worklet";
  for (let index = 1; index < track.length; index++) {
    const left = track[index - 1]!;
    const right = track[index]!;
    if (progress > right[0]) continue;
    if (left[1] === right[1]) return left[1];
    const amount = (progress - left[0]) / (right[0] - left[0]);
    return left[1] + (right[1] - left[1]) * ease(amount);
  }
  return track[track.length - 1]![1];
}

function phase(elapsed: number, delay: number, period: number): number {
  "worklet";
  return ((((elapsed - delay) % period) + period) % period) / period;
}

/** The four motions Orbe has: idle float, working pulse, waiting slow pulse, error dim. */
export function logoAvatarMode(activity: LogoAvatarActivity): LogoAvatarMode {
  "worklet";
  if (activity === "idle" || activity === "waiting" || activity === "error") return activity;
  return "working";
}

/** Each activity's CSS animation delay, so a fleet in one state never moves in lockstep. */
export function logoAvatarDelay(activity: LogoAvatarActivity, traits: LogoAvatarTraits): number {
  "worklet";
  const period = traits.periods[activity];
  return -Math.round(period * traits.phase * 1000) / 1000;
}

/**
 * Stateless UI-thread sampler of the shared 100-unit SVG motion. Web CSS mirrors these
 * authored tracks; callers retain elapsed active time across state changes. Reduced motion
 * holds the neutral pose, with a still halo for a working or waiting bot.
 */
export function logoAvatarFrame(
  activity: LogoAvatarActivity,
  traits: LogoAvatarTraits,
  elapsedMs: number,
  reduced = false,
): LogoAvatarFrame {
  "worklet";
  const mode = logoAvatarMode(activity);
  const result: LogoAvatarFrame = {
    x: 0,
    y: 0,
    rotate: 0,
    dotScale: 1,
    haloScale: 1,
    haloOpacity: mode === "working" || mode === "waiting" ? LOGO_AVATAR_STILL_HALO : 0,
    ink: mode === "error" ? LOGO_AVATAR_ERROR_INK : 1,
  };
  if (reduced || mode === "error") return result;
  const p = phase(elapsedMs, logoAvatarDelay(activity, traits), traits.periods[activity]);
  if (mode === "idle") {
    result.y = sample(LOGO_AVATAR_MOTION_TRACKS.floatY, p);
    result.x = sample(LOGO_AVATAR_MOTION_TRACKS.driftX, p) * traits.side;
    result.rotate = sample(LOGO_AVATAR_MOTION_TRACKS.tilt, p) * traits.side;
    return result;
  }
  const pulse = mode === "working" ? (p * 2) % 1 : p;
  if (mode === "working") result.y = sample(LOGO_AVATAR_MOTION_TRACKS.bob, p);
  result.dotScale = sample(LOGO_AVATAR_MOTION_TRACKS.pulse, pulse);
  result.haloScale = sample(LOGO_AVATAR_MOTION_TRACKS.halo, pulse);
  result.haloOpacity = sample(LOGO_AVATAR_MOTION_TRACKS.haloOpacity, pulse);
  return result;
}
