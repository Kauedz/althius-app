const STORAGE_PREFIX = "althius:bots-sidebar-collapsed:";
/** Folded before we know the user (session still loading), so the choice is not lost. */
const ANONYMOUS_KEY = `${STORAGE_PREFIX}anon`;

export function botsSidebarCollapsedStorageKey(userId: string | null | undefined): string | null {
  if (!userId) return null;
  return `${STORAGE_PREFIX}${userId}`;
}

/** Stored value meaning the person folded the wide panel back into the 64px rail. */
const COLLAPSED = "1";

/** OpenBot wide sidebar: the desktop shell starts with the wide nav panel open; only an explicit fold keeps the rail. */
export function readBotsSidebarCollapsed(userId: string | null | undefined): boolean {
  try {
    const storageKey = botsSidebarCollapsedStorageKey(userId);
    if (storageKey) {
      const stored = window.localStorage.getItem(storageKey);
      if (stored !== null) return stored === COLLAPSED;
    }
    return window.localStorage.getItem(ANONYMOUS_KEY) === COLLAPSED;
  } catch {
    return false;
  }
}

export function writeBotsSidebarCollapsed(
  userId: string | null | undefined,
  collapsed: boolean,
): void {
  const storageKey = botsSidebarCollapsedStorageKey(userId);
  if (!storageKey) return;
  try {
    window.localStorage.setItem(storageKey ?? ANONYMOUS_KEY, collapsed ? COLLAPSED : "0");
  } catch {
    // Ignore quota / private-mode failures; in-memory state still applies.
  }
}
export const BOTS_SIDEBAR_MINI_WIDTH = 64;
export const BOTS_SIDEBAR_DEFAULT_WIDTH = 312;
export const BOTS_SIDEBAR_MIN_WIDTH = 248;
export const BOTS_SIDEBAR_MAX_WIDTH = 480;
export const BOTS_SIDEBAR_SNAP_WIDTH = 160;
const MIN_CHAT_WIDTH = 320;

export function botsSidebarWidthStorageKey(userId: string | null | undefined): string | null {
  return userId ? `althius:bots-sidebar-width:${userId}` : null;
}

export function maximumBotsSidebarWidth(viewportWidth: number): number {
  return Math.max(
    BOTS_SIDEBAR_MIN_WIDTH,
    Math.min(BOTS_SIDEBAR_MAX_WIDTH, viewportWidth - MIN_CHAT_WIDTH),
  );
}

export function clampBotsSidebarWidth(width: number, viewportWidth = Number.POSITIVE_INFINITY) {
  return Math.max(BOTS_SIDEBAR_MIN_WIDTH, Math.min(maximumBotsSidebarWidth(viewportWidth), width));
}

export function readBotsSidebarWidth(userId: string | null | undefined): number {
  const key = botsSidebarWidthStorageKey(userId);
  if (!key) return BOTS_SIDEBAR_DEFAULT_WIDTH;
  try {
    const saved = Number(window.localStorage.getItem(key));
    return Number.isFinite(saved) && saved >= BOTS_SIDEBAR_MIN_WIDTH
      ? clampBotsSidebarWidth(saved)
      : BOTS_SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return BOTS_SIDEBAR_DEFAULT_WIDTH;
  }
}

export function writeBotsSidebarWidth(userId: string | null | undefined, width: number): void {
  const key = botsSidebarWidthStorageKey(userId);
  if (!key || !Number.isFinite(width)) return;
  try {
    window.localStorage.setItem(key, String(clampBotsSidebarWidth(width)));
  } catch {
    // Keep resizing usable when storage is unavailable.
  }
}
