import type { CelestialBodyKey } from "@althius/core";
import { memo } from "react";
import { SinalAvatar } from "./sinal-avatar.js";

/** @deprecated Use SinalAvatar. Every body now draws the same Sinal. */
export const CelestialBody = memo(function CelestialBody({
  color,
  size,
  working,
  motion,
  className,
}: {
  body?: CelestialBodyKey;
  color: string;
  size?: number;
  working?: boolean;
  motion?: boolean;
  className?: string;
}) {
  return (
    <SinalAvatar
      color={color}
      size={size}
      activity={working ? "working" : "idle"}
      motion={motion}
      className={className}
    />
  );
});
