import type { LogoAvatarActivity } from "@althius/core";
import type { CSSProperties } from "react";
import { memo } from "react";
import "./avatars.css";
import { avatarEyeColor, avatarNeedsInkRing, isDefaultAvatarColor } from "./avatar-paint.js";
import type { AvatarVisualState } from "./avatar-state.js";
import { avatarTier, useSuccessFlash, visualStateFor } from "./avatar-state.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { cn } from "./lib/utils.js";

export interface SinalAvatarProps {
  /** Palette color; the default color draws in the primary token. */
  color: string;
  activity?: LogoAvatarActivity;
  /** Forces a visual state (fixtures, tests). */
  state?: AvatarVisualState;
  size?: number;
  motion?: boolean;
  /** With a label the avatar is an image; without one it is decorative. */
  label?: string;
  className?: string;
}

/** Sinal, the avatar of every bot other than Orbe: a solid orb and its planets. */
export const SinalAvatar = memo(function SinalAvatar({
  color,
  activity = "idle",
  state,
  size = 36,
  motion = true,
  label,
  className,
}: SinalAvatarProps) {
  const flash = useSuccessFlash(activity);
  const visual = state ?? (flash ? "sucesso" : visualStateFor(activity));
  const tier = avatarTier(size);
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const isDefault = isDefaultAvatarColor(color);
  const fill = isDefault ? "var(--primary)" : color;
  const pale = !isDefault && avatarNeedsInkRing(color);
  const lg = tier === "lg";
  const small = tier === "xs" || tier === "sm";
  const props = {
    ref,
    className: cn("alt-av alt-sinal select-none", className),
    viewBox: "0 0 100 100",
    width: size,
    height: size,
    "data-state": visual,
    "data-working": visual === "pensando" || visual === "respondendo",
    "data-tier": tier,
    "data-motion": canMove,
    "data-reduced": reducedMotion,
    "data-paused": !visible,
    role: label ? "img" : undefined,
    "aria-label": label,
    "aria-hidden": label ? undefined : true,
    style: {
      width: size,
      height: size,
      "--c": fill,
      "--on": avatarEyeColor(color),
    } as CSSProperties,
  };
  if (small) {
    return (
      <svg {...props}>
        <circle className="pulse p1 fx" cx="44" cy="56" r="34" />
        <circle className="pulse p2 fx" cx="44" cy="56" r="34" />
        <g className="orb fx">
          <circle className={cn("core", pale && "pale")} cx="44" cy="56" r="34" strokeWidth="4" />
        </g>
        <g className="planets vb">
          <circle className="pl" cx="83" cy="18" r="11" />
        </g>
      </svg>
    );
  }
  return (
    <svg {...props}>
      {lg ? <circle className="orbit-line" cx="50" cy="50" r="40" /> : null}
      <circle className="pulse p1 fx" cx="50" cy="50" r="27" />
      <circle className="pulse p2 fx" cx="50" cy="50" r="27" />
      <g className="orb fx">
        <circle className={cn("core", pale && "pale")} cx="50" cy="50" r="27" strokeWidth="2.5" />
        <path className="mark check" d="M39 51 l7.5 7.5 L62 43" />
        <g className="mark bang">
          <path d="M50 38 v14" />
          <path d="M50 61.5 v.5" />
        </g>
      </g>
      <circle className="badge fx" cx="70" cy="30" r="7.5" />
      <g className="planets vb">
        <g className="o1 vb">
          <circle className="pl" cx="50" cy="10" r={lg ? 5 : 6.5} />
        </g>
        <g transform="rotate(128 50 50)">
          <g className="o2 vb">
            <circle className="pl" cx="50" cy="13" r={lg ? 3.6 : 5} opacity=".85" />
          </g>
        </g>
        {lg ? (
          <g transform="rotate(242 50 50)">
            <g className="o3 vb">
              <circle className="pl" cx="50" cy="12" r="2.8" opacity=".7" />
            </g>
          </g>
        ) : null}
      </g>
    </svg>
  );
});
