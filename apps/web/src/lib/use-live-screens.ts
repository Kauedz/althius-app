/*
 * Adapted from OpenMausBot (https://github.com/openmaus/openmausbot)
 * File: src/lib/map-computers.ts
 * Commit: 5e7c989fa81d7a931b1741686bfda1c79ae2f7a0
 * License: Apache-2.0
 */

import type { ScreenFrameItem } from "@althius/contracts";
import { useEffect, useRef, useState } from "react";
import { rpc } from "./rpc";
import { errorText } from "./user-error";

export interface LiveScreenState extends ScreenFrameItem {
  resolvedFrameUrl: string | null;
}

/**
 * Polls `screens.frames` while `enabled` and the browser tab is visible.
 * Unmounts or switching `enabled=false` stops polling so the server's 6s watchdog halts capture.
 */
export function useLiveScreens(enabled: boolean, botIds?: string[]) {
  const [frames, setFrames] = useState<LiveScreenState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cachedByBotRef = useRef<Map<string, { hash: string; url: string }>>(new Map());
  const botIdsKey = botIds?.join(",") ?? "";

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const pollOnce = async () => {
      if (cancelled || document.hidden) return;
      const knownHashes: Record<string, string> = {};
      for (const [id, entry] of cachedByBotRef.current) {
        knownHashes[id] = entry.hash;
      }
      try {
        const res = await rpc.screens.frames({
          ...(botIdsKey ? { botIds: botIdsKey.split(",") } : {}),
          knownHashes,
        });
        if (cancelled) return;
        const merged: LiveScreenState[] = res.frames.map((item) => {
          if (
            item.heldForTakeover ||
            item.computerStatus === "asleep" ||
            item.computerStatus === "off"
          ) {
            cachedByBotRef.current.delete(item.botId);
            return { ...item, resolvedFrameUrl: null };
          }
          if (item.frameDataUrl && item.frameHash) {
            cachedByBotRef.current.set(item.botId, {
              hash: item.frameHash,
              url: item.frameDataUrl,
            });
            return { ...item, resolvedFrameUrl: item.frameDataUrl };
          }
          const cached = cachedByBotRef.current.get(item.botId);
          const resolvedFrameUrl =
            item.unchanged && cached && cached.hash === item.frameHash ? cached.url : null;
          return { ...item, resolvedFrameUrl };
        });
        setFrames(merged);
        setError(null);
        setLoading(false);
        timer = setTimeout(() => {
          void pollOnce();
        }, res.pollAfterMs);
      } catch (err) {
        if (cancelled) return;
        setError(errorText(err, "Could not load live screens"));
        setLoading(false);
        timer = setTimeout(() => {
          void pollOnce();
        }, 6_000);
      }
    };

    setLoading(true);
    void pollOnce();

    const handleVisibility = () => {
      if (document.hidden) {
        clearTimer();
      } else if (!cancelled && timer === null) {
        void pollOnce();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [enabled, botIdsKey]);

  return { frames, loading, error };
}
