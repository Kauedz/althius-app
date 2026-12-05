// Copiado do OpenBot: src/main/agent-dock-window.ts -> apps/desktop/src/agent-dock.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

/** Gap kept between the dock and the screen's work area edges. */
const AGENT_DOCK_MARGIN = 12;
/** The dock never grows past this, whatever its page asks for. */
const AGENT_DOCK_MAX_SIZE: Size = { width: 520, height: 760 };
const AGENT_DOCK_FILE = "agent-dock.json";

/** Pins the dock to the bottom-right corner of the work area, kept fully on screen. */
export function agentDockBounds(workArea: Rect, size: Size): Rect {
  const width = Math.max(
    1,
    Math.min(size.width, AGENT_DOCK_MAX_SIZE.width, workArea.width - AGENT_DOCK_MARGIN * 2),
  );
  const height = Math.max(
    1,
    Math.min(size.height, AGENT_DOCK_MAX_SIZE.height, workArea.height - AGENT_DOCK_MARGIN * 2),
  );
  return {
    x: workArea.x + workArea.width - width - AGENT_DOCK_MARGIN,
    y: workArea.y + workArea.height - height - AGENT_DOCK_MARGIN,
    width,
    height,
  };
}

/** The size the dock page asked for, or null to hide it. Anything malformed hides it too. */
export function agentDockSize(value: unknown): Size | null {
  if (value === null || typeof value !== "object") return null;
  const { width, height } = value as Record<string, unknown>;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const size = { width: Math.ceil(width), height: Math.ceil(height) };
  return size.width >= 1 && size.height >= 1 ? size : null;
}

/** The dock page on the server the app window shows. */
export function agentDockUrl(appUrl: string): string | null {
  try {
    const url = new URL(appUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return new URL("/dock", url.origin).toString();
  } catch {
    return null;
  }
}

/** An in-app path the dock may open in the app window: only `/app` routes, never another origin. */
export function agentDockAppPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  if (!value.startsWith("/app") || value.startsWith("//")) return null;
  try {
    const base = "http://dock.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return null;
    if (url.pathname !== "/app" && !url.pathname.startsWith("/app/")) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/** Whether the person left the dock open; off until they turn it on. */
export async function readAgentDockOpen(userDataDir: string): Promise<boolean> {
  try {
    const saved = JSON.parse(await readFile(path.join(userDataDir, AGENT_DOCK_FILE), "utf8"));
    return saved?.open === true;
  } catch {
    return false;
  }
}

export async function writeAgentDockOpen(userDataDir: string, open: boolean): Promise<void> {
  await writeFile(path.join(userDataDir, AGENT_DOCK_FILE), JSON.stringify({ open }), "utf8");
}
