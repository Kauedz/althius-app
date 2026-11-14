import type { AvatarMotionMode, AvatarPoke, LogoAvatarActivity } from "@althius/core";
import {
  avatarPokeFrame,
  contrastRatio,
  LOGO_AVATAR_DRAWING,
  LOGO_AVATAR_ERROR_INK,
  LOGO_AVATAR_FRAME,
  LOGO_AVATAR_PIVOT,
  logoAvatarDot,
  logoAvatarFrame,
  logoAvatarMode,
  logoAvatarTier,
  logoAvatarTraits,
} from "@althius/core";
import { webLightOverrides } from "@althius/ui-tokens";
import type { ReactNode } from "react";
import { useEffect, useMemo } from "react";
import { Pressable } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Circle, G, Path } from "react-native-svg";
import { useAvatarOnScreen, usePoke } from "../lib/avatar-life";
import { useLogoAvatarClock } from "../lib/logo-avatar-clock";
import { useMobileTokens } from "../lib/native";

const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Mobile's primary is plain ink, so the chief's dot takes the brand red the web uses. */
const BRAND_DOT = webLightOverrides.primary;

/**
 * Orbe, the chief's avatar: the hand-drawn astronaut in the foreground ink with one chest dot in
 * the bot's color, driven by the same deterministic sampler as the web CSS.
 */
export function LogoAvatar({
  color,
  identity,
  size,
  activity,
  motion,
  pokeable = false,
}: {
  color: string;
  identity?: string;
  size: number;
  activity: LogoAvatarActivity;
  motion: AvatarMotionMode;
  pokeable?: boolean;
}) {
  const tokens = useMobileTokens();
  const traits = useMemo(
    () => logoAvatarTraits(identity || color || "default", color),
    [identity, color],
  );
  const reduced = useReducedMotion();
  const onScreen = useAvatarOnScreen();
  const canMove = size >= 24 && motion !== "static" && (motion !== "lazy" || activity !== "idle");
  const milliseconds = useLogoAvatarClock(canMove && onScreen && !reduced);
  const frame = useDerivedValue(() =>
    logoAvatarFrame(activity, traits, milliseconds.value, reduced || !canMove),
  );
  // SVG's native host consumes six-value matrices; no JS transform extraction per frame.
  const body = useAnimatedProps(() => {
    const { x, y, rotate } = frame.value;
    const angle = (rotate * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { x: px, y: py } = LOGO_AVATAR_PIVOT;
    return {
      opacity: 1,
      matrix: [cos, sin, -sin, cos, x + px - cos * px + sin * py, y + py - sin * px - cos * py],
    };
  });
  const dot = logoAvatarDot(size);
  const dotProps = useAnimatedProps(() => ({ r: dot.r * frame.value.dotScale }));
  const haloProps = useAnimatedProps(() => ({
    r: dot.r * 1.9 * frame.value.haloScale,
    opacity: frame.value.haloOpacity,
  }));
  const fill = traits.color ?? BRAND_DOT;
  const ringed =
    traits.color !== null &&
    Math.min(contrastRatio(fill, tokens.background), contrastRatio(fill, tokens.card)) < 2;
  const mode = logoAvatarMode(activity);
  const artwork = (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      <G transform={LOGO_AVATAR_FRAME}>
        <AnimatedG animatedProps={body}>
          <Path
            d={LOGO_AVATAR_DRAWING[logoAvatarTier(size)]}
            fill={tokens.foreground}
            fillRule="evenodd"
            opacity={mode === "error" ? LOGO_AVATAR_ERROR_INK : 1}
          />
          {mode === "working" || mode === "waiting" ? (
            <AnimatedCircle animatedProps={haloProps} cx={dot.cx} cy={dot.cy} fill={fill} />
          ) : null}
          <AnimatedCircle
            animatedProps={dotProps}
            cx={dot.cx}
            cy={dot.cy}
            fill={fill}
            stroke={ringed ? tokens.foreground : "none"}
            strokeWidth={ringed ? dot.ring : 0}
          />
        </AnimatedG>
      </G>
    </Svg>
  );
  return pokeable ? (
    <PokeableLogoAvatar enabled={canMove && onScreen && !reduced} size={size}>
      {artwork}
    </PokeableLogoAvatar>
  ) : (
    artwork
  );
}

/** Reuse the existing tap clips without allocating a second continuous clock. */
function PokeableLogoAvatar({
  enabled,
  size,
  children,
}: {
  enabled: boolean;
  size: number;
  children: ReactNode;
}) {
  const poke = useSharedValue<AvatarPoke | null>(null);
  const pokeProgress = useSharedValue(1);
  const play = usePoke({ poke, pokeProgress }, enabled);
  const style = useAnimatedStyle(() => {
    const extra = poke.value ? avatarPokeFrame(poke.value, pokeProgress.value) : null;
    return {
      transform: [
        { translateY: (extra?.translateY ?? 0) * size },
        { rotate: `${extra?.rotate ?? 0}deg` },
        { scaleY: extra?.scaleY ?? 1 },
      ],
    };
  });
  useEffect(() => {
    if (!enabled) {
      cancelAnimation(pokeProgress);
      poke.value = null;
      pokeProgress.value = 1;
    }
    return () => cancelAnimation(pokeProgress);
  }, [enabled, poke, pokeProgress]);
  // Like the original avatar, this is a visual toy rather than an accessible action.
  return (
    <Pressable accessible={false} onPress={play}>
      <Animated.View style={style}>{children}</Animated.View>
    </Pressable>
  );
}
