import { ORGANIC_AVATAR_LOOKS, organicAvatarFamily, organicAvatarLook } from "./avatar-shape.js";

/** The scribbled planets a bot avatar can be, in the order Avatar Studio lists them. */
export const CELESTIAL_BODY_KEYS = [
  "earth",
  "ringed",
  "crater",
  "loops",
  "pebble",
  "marbled",
  "pocked",
  "swirl",
] as const;

export type CelestialBodyKey = (typeof CELESTIAL_BODY_KEYS)[number];

function bodyAt(index: number): CelestialBodyKey {
  const count = CELESTIAL_BODY_KEYS.length;
  return CELESTIAL_BODY_KEYS[((index % count) + count) % count]!;
}

/** The body a saved `#COLOR::shape_N` value draws; an index past the catalog wraps around. */
export function celestialBodyForShape(shapeIndex: number): CelestialBodyKey {
  return bodyAt(shapeIndex);
}

/**
 * The body a bot gets when it has no chosen shape. It follows the organic look the bot's id
 * picks, so bots that used to look different still do. The old heart family, which new bots no
 * longer receive, falls back to the first body.
 */
export function celestialBodyForIdentity(identity: string): CelestialBodyKey {
  const look = ORGANIC_AVATAR_LOOKS.indexOf(organicAvatarLook(organicAvatarFamily(identity)));
  return bodyAt(Math.max(look, 0));
}
