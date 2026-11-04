import {
  BOT_AVATAR_COLORS,
  DEFAULT_BOT_AVATAR_COLOR,
  resolvePersonaColorDef,
  shippedHash,
  shippedRandom,
} from "./bot-avatar-colors.js";

/** Every supported track completes whole cycles in this exact export interval. */
export const LOGO_AVATAR_LOOP_MS = 24_000;

/** A saved bot id supplies the colour seed; this stream never advances its motion clocks. */
export function seededLogoAvatarColor(identity: string): string {
  const random = shippedRandom(shippedHash(`logo-avatar/color/v1/${identity}`));
  return BOT_AVATAR_COLORS[Math.floor(random() * BOT_AVATAR_COLORS.length)]!;
}

/**
 * The hex of Orbe's chest dot, or null for the brand primary: a bot with no saved colour, or
 * with the default violet, keeps the red dot from the sketch.
 */
export function logoAvatarDotColor(identity: string, color?: string | null): string | null {
  if (!color) return null;
  const hex = resolvePersonaColorDef(identity, color).hex;
  return hex.toLowerCase() === DEFAULT_BOT_AVATAR_COLOR.toLowerCase() ? null : hex;
}

/** Evaluate once per identity, never on an animation frame or from React's useId. */
export function logoAvatarTraits(identity: string, color?: string | null) {
  const random = shippedRandom(shippedHash(`logo-avatar/v3/${identity}`));
  const phase = random();
  const side = random() > 0.5 ? 1 : -1;
  return {
    /** The dot's hex; null draws the brand primary. */
    color: logoAvatarDotColor(identity, color),
    phase,
    side,
    periods: {
      idle: LOGO_AVATAR_LOOP_MS,
      working: 3000,
      reading: 3000,
      writing: 3000,
      thinking: 3000,
      computer: 3000,
      waiting: 3000,
      error: LOGO_AVATAR_LOOP_MS,
    },
  } as const;
}
