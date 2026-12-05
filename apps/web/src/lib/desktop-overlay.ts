import type { AlthiusDesktopOverlay } from "@althius/contracts";
import type { RefObject } from "react";
import { useEffect, useLayoutEffect } from "react";

/** Same cadence as the app's roster, so a bot's state shows as quickly in an overlay as there. */
export const OVERLAY_REFRESH_MS = 3_000;

/** The desktop overlay windows are transparent: only the overlay itself paints. */
export function useTransparentOverlayPage() {
  useEffect(() => {
    document.documentElement.classList.add("desktop-overlay");
    return () => document.documentElement.classList.remove("desktop-overlay");
  }, []);
}

/** Tells the overlay window how big its content is, or to hide while there is nothing to show. */
export function usePresentedSize(
  overlay: AlthiusDesktopOverlay | undefined,
  ref: RefObject<HTMLElement | null>,
  visible: boolean,
) {
  useLayoutEffect(() => {
    if (!overlay) return;
    const element = ref.current;
    if (!visible || !element) {
      void overlay.present(null);
      return;
    }
    const report = () =>
      void overlay.present({ width: element.offsetWidth, height: element.offsetHeight });
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [overlay, ref, visible]);
}
