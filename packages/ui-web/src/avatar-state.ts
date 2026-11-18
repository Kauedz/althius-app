import type { LogoAvatarActivity } from "@althius/core";
import { useEffect, useRef, useState } from "react";

export type AvatarVisualState =
  | "ocioso"
  | "pensando"
  | "respondendo"
  | "aguardando"
  | "sucesso"
  | "erro";

export type AvatarTier = "xs" | "sm" | "md" | "lg";

export function visualStateFor(activity: LogoAvatarActivity): AvatarVisualState {
  switch (activity) {
    case "thinking":
    case "reading":
    case "computer":
      return "pensando";
    case "writing":
    case "working":
      return "respondendo";
    case "waiting":
      return "aguardando";
    case "error":
      return "erro";
    default:
      return "ocioso";
  }
}

export function avatarTier(size: number): AvatarTier {
  return size <= 16 ? "xs" : size <= 24 ? "sm" : size < 48 ? "md" : "lg";
}

const SUCCESS_MS = 1600;
const isBusy = (activity: LogoAvatarActivity) =>
  visualStateFor(activity) === "pensando" || visualStateFor(activity) === "respondendo";

/** True for 1.6s after a busy activity ends straight into idle. */
export function useSuccessFlash(activity: LogoAvatarActivity): boolean {
  const previous = useRef(activity);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    const before = previous.current;
    previous.current = activity;
    if (activity === "idle" && isBusy(before)) {
      setFlash(true);
      const timer = setTimeout(() => setFlash(false), SUCCESS_MS);
      return () => clearTimeout(timer);
    }
    setFlash(false);
  }, [activity]);
  return flash;
}
