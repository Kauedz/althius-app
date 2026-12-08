import type { BotAvatarSet } from "@althius/contracts";
import type { BotColorDef, LogoAvatarActivity } from "@althius/core";
import {
  ACTIVE_RUN_STATUSES,
  BOT_AVATAR_COLORS,
  BOT_COLOR_LIST,
  CELESTIAL_BODY_KEYS,
  DEFAULT_BOT_AVATAR_COLOR,
  resolvePersonaColorDef,
} from "@althius/core";
import type { ComponentProps } from "react";
import { memo, useMemo } from "react";
import { useBotAvatarActivity } from "./bot-avatar-activity.js";
import { cn } from "./lib/utils.js";
import { PicoAvatar } from "./pico-avatar.js";
import { SinalAvatar } from "./sinal-avatar.js";
import "./styles.css";

export type { BotColorDef };
export { BOT_AVATAR_COLORS, BOT_COLOR_LIST, DEFAULT_BOT_AVATAR_COLOR, resolvePersonaColorDef };

export function parseBotAvatar(
  rawColor: string,
  _identity?: string,
): {
  color: string;
  shapeIndex?: number;
  isImage: boolean;
  imageUrl?: string;
} {
  if (!rawColor) return { color: "#FD6D1F", isImage: false };
  // Only data: image URLs are rendered. Arbitrary http(s)/blob values in `color`
  // must not become <img src> (SSRF / tracking when other members view the bot).
  if (rawColor.startsWith("data:image/")) {
    return { color: "#FD6D1F", isImage: true, imageUrl: rawColor };
  }
  if (rawColor.includes("::shape_")) {
    const parts = rawColor.split("::shape_");
    const rawShapeIdx = parts[1] ?? "0";
    const parsedShapeIdx = /^\d+$/.test(rawShapeIdx) ? Number(rawShapeIdx) : 0;
    const shapeIdx = Number.isSafeInteger(parsedShapeIdx) ? parsedShapeIdx : 0;
    return {
      color: parts[0] || "#FD6D1F",
      shapeIndex: shapeIdx % CELESTIAL_BODY_KEYS.length,
      isImage: false,
    };
  }
  return { color: rawColor, isImage: false };
}

const AVATAR_HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function defaultBotAvatarValue(rawColor: string): string {
  const parsed = parseBotAvatar(rawColor);
  if (rawColor && !parsed.isImage && AVATAR_HEX.test(parsed.color)) return parsed.color;
  return DEFAULT_BOT_AVATAR_COLOR;
}

export interface BotAvatarProps {
  color: string;
  avatarSet?: BotAvatarSet;
  activity?: LogoAvatarActivity;
  size?: number;
  status?: string;
  identity?: string;
  className?: string;
}

export const BotAvatar = memo(function BotAvatar({
  color,
  avatarSet,
  activity,
  size = 36,
  status,
  identity = "",
  className,
}: BotAvatarProps) {
  const isWorking = ACTIVE_RUN_STATUSES.some((s) => s === status);

  const parsed = useMemo(() => parseBotAvatar(color, identity), [color, identity]);
  const effectiveId = identity || parsed.color || "agent";

  const colorDef = useMemo(
    () => resolvePersonaColorDef(effectiveId, parsed.color),
    [effectiveId, parsed.color],
  );

  if (parsed.isImage && parsed.imageUrl) {
    return (
      <div
        className={cn("althius-bot-avatar relative shrink-0 select-none", className)}
        data-working={isWorking}
        style={{ width: size, height: size }}
      >
        <div className="althius-bot-avatar-picture relative flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-border bg-secondary">
          <img src={parsed.imageUrl} alt="" className="h-full w-full object-cover" />
        </div>
        {isWorking ? (
          <svg
            className="althius-bot-avatar-ring althius-bot-avatar-ring-working absolute pointer-events-none"
            style={{
              inset: -4,
              width: size + 8,
              height: size + 8,
            }}
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="24"
              cy="24"
              r="22"
              className="stroke-status-working"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray="45 80"
            />
          </svg>
        ) : null}
      </div>
    );
  }

  // The drawn avatars share the wrapper the photo branch already has: it carries the working
  // state and the halo, a single expanding ring while the bot works (Manual v2.0, cap. 09).
  // className stays on the avatar itself, so icon sizing in a button still cannot shrink it.
  const avatar =
    parsed.shapeIndex === undefined && avatarSet === "althius" ? (
      <LivePicoAvatar
        color={color ? colorDef.hex : undefined}
        identity={effectiveId}
        size={size}
        activity={activity}
        status={status}
        className={className}
      />
    ) : (
      <SinalAvatar
        color={colorDef.hex}
        size={size}
        activity={activity ?? (isWorking ? "working" : "idle")}
        className={className}
      />
    );
  return (
    <div
      className="althius-bot-avatar relative shrink-0 select-none"
      data-working={isWorking}
      style={{ width: size, height: size }}
    >
      {isWorking ? <span aria-hidden="true" className="althius-bot-avatar-halo" /> : null}
      {avatar}
    </div>
  );
});

/** Only live Althius consumers subscribe to public activity updates. */
function LivePicoAvatar({
  identity,
  status,
  activity,
  ...props
}: Omit<ComponentProps<typeof PicoAvatar>, "activity"> & {
  identity: string;
  status?: string;
  activity?: LogoAvatarActivity;
}) {
  if (activity !== undefined) return <PicoAvatar {...props} activity={activity} />;
  return <SubscribedPico {...props} identity={identity} status={status} />;
}

function SubscribedPico({
  identity,
  status,
  ...props
}: Omit<ComponentProps<typeof PicoAvatar>, "activity"> & { identity: string; status?: string }) {
  const activity = useBotAvatarActivity(identity, status);
  return <PicoAvatar {...props} activity={activity} />;
}
