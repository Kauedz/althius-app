import { parseBotAvatarValue } from "@althius/contracts";
import type { LogoAvatarActivity } from "@althius/core";
import {
  LOGO_AVATAR_DRAWING,
  LOGO_AVATAR_FRAME,
  logoAvatarDelay,
  logoAvatarDot,
  logoAvatarMode,
  logoAvatarTier,
  logoAvatarTraits,
} from "@althius/core";
import type { CSSProperties } from "react";
import { memo, useMemo } from "react";
import { celestialDotNeedsRing } from "./celestial-body.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { useLogoAvatarClock } from "./hooks/use-logo-avatar-clock.js";
import { cn } from "./lib/utils.js";
import "./logo-avatar.css";

/**
 * Orbe, the chief's avatar: the hand-drawn astronaut in the foreground ink, with one chest dot
 * in the bot's color (the brand red with no saved color or the default violet). BotAvatar owns
 * set selection and custom images.
 */
export const LogoAvatar = memo(function LogoAvatar({
  activity = "idle",
  size = 38,
  avatarValue,
  identity,
  label,
  motion = true,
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
  const saved = useMemo(() => {
    const parsed = avatarValue ? parseBotAvatarValue(avatarValue) : null;
    return parsed && "color" in parsed ? parsed.color : undefined;
  }, [avatarValue]);
  const traits = useMemo(
    () => logoAvatarTraits(identity || saved || "default", saved),
    [identity, saved],
  );
  const mode = logoAvatarMode(activity);
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  useLogoAvatarClock(ref, mode, canMove && visible && !reducedMotion, canMove);
  const dot = logoAvatarDot(size);
  const ringed = traits.color !== null && celestialDotNeedsRing(traits.color);
  const dotFill = traits.color ?? "var(--primary)";
  return (
    <svg
      ref={ref}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn("althius-logo-avatar shrink-0 text-foreground select-none", className)}
      data-activity={activity}
      data-mode={mode}
      data-working={activity !== "idle" && activity !== "error"}
      data-vector-body="true"
      data-motion={canMove}
      data-small={size < 24}
      data-paused={!visible}
      data-color={traits.color ?? undefined}
      data-tier={logoAvatarTier(size)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={
        {
          // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
          width: size,
          height: size,
          "--logo-side": traits.side,
          "--logo-move-duration": `${traits.periods[activity]}ms`,
          "--logo-move-delay": `${logoAvatarDelay(activity, traits)}ms`,
        } as CSSProperties
      }
    >
      <g transform={LOGO_AVATAR_FRAME}>
        <g className="logo-avatar-float">
          <g className="logo-avatar-sway">
            <path
              className="logo-avatar-ink"
              d={LOGO_AVATAR_DRAWING[logoAvatarTier(size)]}
              fill="currentColor"
              fillRule="evenodd"
            />
            {mode === "working" || mode === "waiting" ? (
              <circle
                className="logo-avatar-halo"
                cx={dot.cx}
                cy={dot.cy}
                r={dot.r * 1.9}
                fill={dotFill}
              />
            ) : null}
            <circle
              className="logo-avatar-dot"
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={dotFill}
              stroke={ringed ? "currentColor" : "none"}
              strokeWidth={ringed ? dot.ring : undefined}
            />
          </g>
        </g>
      </g>
    </svg>
  );
});
