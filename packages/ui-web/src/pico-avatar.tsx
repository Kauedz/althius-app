import type { LogoAvatarActivity } from "@althius/core";
import type { CSSProperties } from "react";
import { memo } from "react";
import "./avatars.css";
import { avatarEyeColor, avatarNeedsInkRing, isDefaultAvatarColor } from "./avatar-paint.js";
import type { AvatarVisualState } from "./avatar-state.js";
import { avatarTier, useSuccessFlash, visualStateFor } from "./avatar-state.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { cn } from "./lib/utils.js";

/** The logo's Î› with soft corners and two legs. */
const PICO_BODY_PATH =
  "M44.78 19.68Q50 10 55.22 19.68L86.73 78.08Q91 86 82 86L67 86Q63 86 60.48 82.9L54.41 75.43Q50 70 45.59 75.43L39.52 82.9Q37 86 33 86L18 86Q9 86 13.27 78.08Z";

export interface PicoAvatarProps {
  /** Saved bot color. None, or the default color, draws the logo itself. */
  color?: string;
  activity?: LogoAvatarActivity;
  /** Forces a visual state (fixtures, tests). */
  state?: AvatarVisualState;
  size?: number;
  motion?: boolean;
  /** With a label the avatar is an image; without one it is decorative. */
  label?: string;
  className?: string;
}

/** Pico, the avatar of the Orbe bot. */
export const PicoAvatar = memo(function PicoAvatar({
  color,
  activity = "idle",
  state,
  size = 38,
  motion = true,
  label,
  className,
}: PicoAvatarProps) {
  const flash = useSuccessFlash(activity);
  const visual = state ?? (flash ? "sucesso" : visualStateFor(activity));
  const tier = avatarTier(size);
  const small = tier === "xs" || tier === "sm";
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const custom = color && !isDefaultAvatarColor(color) ? color : undefined;
  const body = custom ?? "var(--foreground)";
  const eye = custom ? avatarEyeColor(custom) : "var(--background)";
  const dot = custom ? "var(--foreground)" : "var(--primary)";
  const pale = custom !== undefined && avatarNeedsInkRing(custom);
  const E = small
    ? { lx: 35.75, rx: 53.75, w: 10.5, h: 17, rr: 5.25, cy: 53.5 }
    : { lx: 36.7, rx: 54.7, w: 8.6, h: 14.5, rr: 4.3, cy: 52.25 };
  const dotR = small ? 11 : 8;
  return (
    <svg
      ref={ref}
      className={cn("alt-av alt-pico select-none", className)}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      data-activity={activity}
      data-color={color}
      data-state={visual}
      data-working={activity !== "idle" && activity !== "error"}
      data-tier={tier}
      data-motion={canMove}
      data-reduced={reducedMotion}
      data-paused={!visible}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={
        {
          width: size,
          height: size,
          "--body": body,
          "--eye": eye,
          "--dot": dot,
        } as CSSProperties
      }
    >
      {small ? null : (
        <>
          <g className="m1 vb">
            <circle className="mini" cx="50" cy="3" r="2.6" />
          </g>
          <g transform="rotate(200 50 50)">
            <g className="m2 vb">
              <circle className="mini" cx="50" cy="0" r="2" />
            </g>
          </g>
        </>
      )}
      <g className="fig fx">
        <path className={cn("body", pale && "pale")} d={PICO_BODY_PATH} />
        <g className="eyes fx">
          <rect
            className="eye"
            x={E.lx}
            y="45"
            width={E.w}
            height={E.h}
            rx={E.rr}
            transform={`rotate(8 41 ${E.cy})`}
          />
          <rect
            className="eye"
            x={E.rx}
            y="45"
            width={E.w}
            height={E.h}
            rx={E.rr}
            transform={`rotate(-8 59 ${E.cy})`}
          />
          <path className="happy" d="M35.5 58 q5.5 -8 11 0" />
          <path className="happy" d="M53.5 58 q5.5 -8 11 0" />
          <path className="sad" d="M35.5 53 l10 3" />
          <path className="sad" d="M64.5 53 l-10 3" />
        </g>
      </g>
      <g className="dorb vb">
        <g className="dotwrap fx">
          <circle className="ring fx" cx="84" cy="17" r={dotR} />
          <circle className="dot" cx="84" cy="17" r={dotR} />
        </g>
      </g>
    </svg>
  );
});
