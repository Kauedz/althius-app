import type { MarketingChannel, MarketingPostPlatform } from "@althius/contracts";

const PLATFORM_NAMES: Record<MarketingPostPlatform, string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
};

/** Ids are cuids (or uuids); they must never reach the screen as a channel name. */
const ID_LIKE =
  /^(c[a-z0-9]{20,31}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function platformName(platform: MarketingPostPlatform): string {
  return PLATFORM_NAMES[platform];
}

/**
 * Human-readable channel name: the saved account label (handle or account name), falling back
 * to "<Platform> (no name)" when the label is empty or looks like an internal id.
 */
export function channelDisplayName(
  channel: Pick<MarketingChannel, "id" | "platform" | "accountLabel">,
  unnamedLabel: (platformName: string) => string,
): string {
  const label = channel.accountLabel?.trim() ?? "";
  if (label && label !== channel.id && !ID_LIKE.test(label)) return label;
  return unnamedLabel(platformName(channel.platform));
}
