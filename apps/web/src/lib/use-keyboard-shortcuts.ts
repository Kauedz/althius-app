import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { desktopBridge } from "./desktop";
import {
  FIXED_SHORTCUTS,
  type FixedShortcut,
  fixedShortcutChord,
  parseShortcutOverrides,
  resolveShortcut,
  SHORTCUT_COMMANDS,
  SHORTCUTS_STORAGE_KEY,
  type ShortcutCommand,
  type ShortcutEnvironment,
  type ShortcutOverrides,
  serializeShortcutOverrides,
  shortcutEnvironment,
  shortcutMatches,
} from "./keyboard-shortcuts";

const listeners = new Set<() => void>();

function readOverrides(): string | null {
  try {
    return localStorage.getItem(SHORTCUTS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SHORTCUTS_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** This browser's shortcut changes, and a setter that every open screen hears. */
export function useShortcutOverrides(): [ShortcutOverrides, (next: ShortcutOverrides) => void] {
  const raw = useSyncExternalStore(subscribe, readOverrides, () => null);
  const overrides = useMemo(() => parseShortcutOverrides(raw), [raw]);
  const save = useCallback((next: ShortcutOverrides) => {
    try {
      localStorage.setItem(SHORTCUTS_STORAGE_KEY, serializeShortcutOverrides(next));
    } catch {
      // Private mode: the change lasts until the page reloads.
    }
    for (const listener of listeners) listener();
  }, []);
  return [overrides, save];
}

export function useShortcutEnvironment(): ShortcutEnvironment {
  return useMemo(
    () =>
      shortcutEnvironment(
        typeof navigator === "undefined" ? undefined : navigator,
        Boolean(desktopBridge()),
      ),
    [],
  );
}

/** While a settings row records a new chord, the app's shortcuts stay quiet. */
let recording = false;
export function setShortcutRecording(value: boolean): void {
  recording = value;
}

export type ShortcutHandlers = Partial<Record<ShortcutCommand | FixedShortcut, () => void>>;

/** Runs the handler of the shortcut a key press matches. */
export function useKeyboardShortcuts(handlers: ShortcutHandlers): void {
  const [overrides] = useShortcutOverrides();
  const environment = useShortcutEnvironment();
  const current = useRef(handlers);
  current.current = handlers;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (recording || event.defaultPrevented || event.repeat) return;
      for (const command of SHORTCUT_COMMANDS) {
        const handler = current.current[command];
        if (handler && shortcutMatches(event, resolveShortcut(command, overrides, environment))) {
          event.preventDefault();
          handler();
          return;
        }
      }
      for (const fixed of FIXED_SHORTCUTS) {
        const handler = current.current[fixed];
        if (handler && shortcutMatches(event, fixedShortcutChord(fixed, environment))) {
          event.preventDefault();
          handler();
          return;
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overrides, environment]);
}
