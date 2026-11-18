import { parseBotAvatarValue } from "@althius/contracts";
import type { LogoAvatarActivity } from "@althius/core";
import { memo, useMemo } from "react";
import { PicoAvatar } from "./pico-avatar.js";

/** @deprecated Use PicoAvatar. */
export const LogoAvatar = memo(function LogoAvatar({
  activity,
  size,
  avatarValue,
  label,
  motion,
  className,
}: {
  activity?: LogoAvatarActivity;
  size?: number;
  avatarValue?: string;
  identity?: string;
  label?: string;
  motion?: boolean;
  className?: string;
}) {
  const color = useMemo(() => {
    const parsed = avatarValue ? parseBotAvatarValue(avatarValue) : null;
    return parsed && "color" in parsed ? parsed.color : undefined;
  }, [avatarValue]);
  return (
    <PicoAvatar
      color={color}
      activity={activity}
      size={size}
      label={label}
      motion={motion}
      className={className}
    />
  );
});
