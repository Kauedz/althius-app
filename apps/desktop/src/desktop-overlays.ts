// Copiado do OpenBot: src/main/agent-dock-window.ts and src/main/dynamic-island-window.ts
// -> apps/desktop/src/desktop-overlays.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

/** The always-on-top windows beside the app: the agent dock and the dynamic island. */
export const OVERLAY_KINDS = ["dock", "island"] as const;
export type OverlayKind = (typeof OVERLAY_KINDS)[number];
export type OverlayPreferences = Record<OverlayKind, boolean>;

/** Gap kept between an overlay and the screen's work area edges. */
const OVERLAY_MARGIN = 12;
/** An overlay never grows past this, whatever its page asks for. */
const OVERLAY_MAX_SIZE: Record<OverlayKind, Size> = {
  dock: { width: 520, height: 760 },
  island: { width: 560, height: 240 },
};
const OVERLAY_PATHS: Record<OverlayKind, string> = { dock: "/dock", island: "/island" };
const PREFERENCES_FILE = "desktop-overlays.json";

export function overlayKind(value: unknown): OverlayKind | null {
  return OVERLAY_KINDS.find((kind) => kind === value) ?? null;
}

/**
 * The dock sits in the bottom-right corner of the work area; the island hangs from the top
 * edge, centered. Both stay fully on screen.
 */
export function overlayBounds(kind: OverlayKind, workArea: Rect, size: Size): Rect {
  const max = OVERLAY_MAX_SIZE[kind];
  const width = Math.max(1, Math.min(size.width, max.width, workArea.width - OVERLAY_MARGIN * 2));
  const height = Math.max(
    1,
    Math.min(size.height, max.height, workArea.height - OVERLAY_MARGIN * 2),
  );
  if (kind === "island") {
    return {
      x: workArea.x + Math.round((workArea.width - width) / 2),
      y: workArea.y + OVERLAY_MARGIN / 2,
      width,
      height,
    };
  }
  return {
    x: workArea.x + workArea.width - width - OVERLAY_MARGIN,
    y: workArea.y + workArea.height - height - OVERLAY_MARGIN,
    width,
    height,
  };
}

/** The size an overlay page asked for, or null to hide it. Anything malformed hides it too. */
export function overlaySize(value: unknown): Size | null {
  if (value === null || typeof value !== "object") return null;
  const { width, height } = value as Record<string, unknown>;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const size = { width: Math.ceil(width), height: Math.ceil(height) };
  return size.width >= 1 && size.height >= 1 ? size : null;
}

/** The overlay's page on the server the app window shows. */
export function overlayUrl(kind: OverlayKind, appUrl: string): string | null {
  try {
    const url = new URL(appUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return new URL(OVERLAY_PATHS[kind], url.origin).toString();
  } catch {
    return null;
  }
}

/** An in-app path an overlay may open in the app window: only `/app` routes, never another origin. */
export function overlayAppPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  if (!value.startsWith("/app") || value.startsWith("//")) return null;
  try {
    const base = "http://overlay.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return null;
    if (url.pathname !== "/app" && !url.pathname.startsWith("/app/")) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/** Which overlays the person left on; all off until they turn one on. */
export async function readOverlayPreferences(userDataDir: string): Promise<OverlayPreferences> {
  try {
    const saved = JSON.parse(await readFile(path.join(userDataDir, PREFERENCES_FILE), "utf8"));
    return { dock: saved?.dock === true, island: saved?.island === true };
  } catch {
    return { dock: false, island: false };
  }
}

export async function writeOverlayPreferences(
  userDataDir: string,
  preferences: OverlayPreferences,
): Promise<void> {
  await writeFile(path.join(userDataDir, PREFERENCES_FILE), JSON.stringify(preferences), "utf8");
}
