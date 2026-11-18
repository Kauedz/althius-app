import { contrastRatio, DEFAULT_BOT_AVATAR_COLOR, resolvePersonaColorDef } from "@althius/core";
import { webDarkTokens, webLightTokens } from "@althius/ui-tokens";

/** The one place that decides whether a saved color is the default bot color. */
export function isDefaultAvatarColor(color: string | undefined): boolean {
  return color?.toLowerCase() === DEFAULT_BOT_AVATAR_COLOR.toLowerCase();
}

const SURFACES = [webLightTokens, webDarkTokens].flatMap((theme) => [
  theme.background,
  theme.card,
  theme.popover,
]);

/** Pale bot colors (white, yellow) get an ink outline so they never melt into a surface. */
export function avatarNeedsInkRing(color: string): boolean {
  return Math.min(...SURFACES.map((surface) => contrastRatio(color, surface))) < 2;
}

/** Color of the marks drawn on top of a bot-colored body. */
export function avatarEyeColor(color: string): string {
  return resolvePersonaColorDef("avatar", color).eyeColor;
}
