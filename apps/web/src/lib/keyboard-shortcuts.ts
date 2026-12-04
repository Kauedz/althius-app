/**
 * Rebindable keyboard shortcuts, ported from OpenBot
 * (packages/ui/src/features/settings/keyboard-shortcuts.ts and conversation/talk-key.ts) for the
 * commands Althius has. Overrides live in this browser, like the rest of the UI preferences.
 */

export const SHORTCUT_COMMANDS = [
  "globalSearch",
  "newAgent",
  "previousChat",
  "nextChat",
  "focusComposer",
  "showShortcuts",
] as const;
export type ShortcutCommand = (typeof SHORTCUT_COMMANDS)[number];

/** Shown in settings but not rebindable. */
export const FIXED_SHORTCUTS = ["openSettings"] as const;
export type FixedShortcut = (typeof FIXED_SHORTCUTS)[number];

export type ShortcutPlatform = "darwin" | "win32" | "linux";

export interface ShortcutChord {
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
  readonly code: string;
}

export type ShortcutOverrides = Partial<Record<ShortcutCommand, ShortcutChord>>;

export interface ShortcutEnvironment {
  readonly platform: ShortcutPlatform;
  /** In a browser tab, the browser keeps some chords for itself. */
  readonly browser: boolean;
}

type Modifiers = Partial<Pick<ShortcutChord, "ctrl" | "alt" | "shift" | "meta">> & {
  readonly primary?: true;
};

function chord(code: string, modifiers: Modifiers, mac: boolean): ShortcutChord {
  return {
    ctrl: modifiers.ctrl === true || (modifiers.primary === true && !mac),
    alt: modifiers.alt === true,
    shift: modifiers.shift === true,
    meta: modifiers.meta === true || (modifiers.primary === true && mac),
    code,
  };
}

const DEFAULTS: Record<ShortcutCommand, { code: string; modifiers: Modifiers }> = {
  globalSearch: { code: "KeyK", modifiers: { primary: true } },
  newAgent: { code: "KeyE", modifiers: { primary: true, shift: true } },
  previousChat: { code: "ArrowUp", modifiers: { alt: true, shift: true } },
  nextChat: { code: "ArrowDown", modifiers: { alt: true, shift: true } },
  focusComposer: { code: "Escape", modifiers: { shift: true } },
  showShortcuts: { code: "Slash", modifiers: { primary: true } },
};

export function defaultShortcut(
  command: ShortcutCommand,
  environment: ShortcutEnvironment,
): ShortcutChord {
  const { code, modifiers } = DEFAULTS[command];
  return chord(code, modifiers, environment.platform === "darwin");
}

export function fixedShortcutChord(
  _fixed: FixedShortcut,
  environment: ShortcutEnvironment,
): ShortcutChord {
  return chord("Comma", { primary: true }, environment.platform === "darwin");
}

export function resolveShortcut(
  command: ShortcutCommand,
  overrides: ShortcutOverrides,
  environment: ShortcutEnvironment,
): ShortcutChord {
  return overrides[command] ?? defaultShortcut(command, environment);
}

const PUNCTUATION: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

const NAVIGATION_CODES = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Tab",
  "Escape",
]);

export function isShortcutCode(code: string): boolean {
  return (
    /^Key[A-Z]$/.test(code) ||
    /^Digit[0-9]$/.test(code) ||
    /^F([1-9]|1[0-9]|2[0-4])$/.test(code) ||
    code in PUNCTUATION ||
    NAVIGATION_CODES.has(code)
  );
}

export function isValidShortcut(key: ShortcutChord): boolean {
  if (!isShortcutCode(key.code)) return false;
  return (
    key.ctrl ||
    key.alt ||
    key.meta ||
    /^F\d+$/.test(key.code) ||
    (key.shift && key.code === "Escape")
  );
}

/** Copy, paste, undo, select all, close tab and the like: never taken over. */
const PRIMARY_RESERVED_CODES = new Set([
  "KeyA",
  "KeyC",
  "KeyF",
  "KeyG",
  "KeyH",
  "KeyL",
  "KeyM",
  "KeyN",
  "KeyP",
  "KeyQ",
  "KeyR",
  "KeyS",
  "KeyT",
  "KeyV",
  "KeyW",
  "KeyX",
  "KeyZ",
  "Comma",
  "Period",
  "Equal",
  "Minus",
  "Digit0",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
]);

export function isReservedShortcut(key: ShortcutChord, environment: ShortcutEnvironment): boolean {
  const mac = environment.platform === "darwin";
  const primaryOnly = (mac ? key.meta && !key.ctrl : key.ctrl && !key.meta) && !key.alt;
  if (environment.browser && key.code === "Tab" && key.ctrl && !key.alt && !key.meta) return true;
  if (!primaryOnly) return false;
  if (!key.shift) return PRIMARY_RESERVED_CODES.has(key.code);
  return key.code === "KeyZ" || key.code === "KeyG" || key.code === "KeyT" || key.code === "KeyN";
}

export function sameShortcut(left: ShortcutChord, right: ShortcutChord): boolean {
  return (
    left.ctrl === right.ctrl &&
    left.alt === right.alt &&
    left.shift === right.shift &&
    left.meta === right.meta &&
    left.code === right.code
  );
}

export function withShortcut(
  overrides: ShortcutOverrides,
  command: ShortcutCommand,
  key: ShortcutChord | null,
): ShortcutOverrides {
  const next: ShortcutOverrides = {};
  for (const name of SHORTCUT_COMMANDS) {
    const value = name === command ? key : overrides[name];
    if (value) next[name] = value;
  }
  return next;
}

export type ShortcutRefusal =
  | { readonly kind: "invalid" }
  | { readonly kind: "reserved" }
  | { readonly kind: "taken"; readonly command: ShortcutCommand | FixedShortcut };

export function shortcutRefusal(
  command: ShortcutCommand,
  key: ShortcutChord,
  overrides: ShortcutOverrides,
  environment: ShortcutEnvironment,
): ShortcutRefusal | null {
  if (!isValidShortcut(key)) return { kind: "invalid" };
  if (isReservedShortcut(key, environment)) return { kind: "reserved" };
  if (FIXED_SHORTCUTS.some((fixed) => sameShortcut(fixedShortcutChord(fixed, environment), key)))
    return { kind: "taken", command: "openSettings" };
  const owner = SHORTCUT_COMMANDS.find(
    (other) =>
      other !== command && sameShortcut(resolveShortcut(other, overrides, environment), key),
  );
  return owner ? { kind: "taken", command: owner } : null;
}

export interface ShortcutKeyEvent {
  readonly code: string;
  readonly key?: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly isComposing?: boolean;
  readonly target?: EventTarget | null;
}

function editableTarget(target: EventTarget | null | undefined): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

const CHARACTER_CODES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PUNCTUATION).map(([code, character]) => [character, code]),
);

/** The key's code on the layout the person types with, so Cmd+K stays on the letter K. */
export function shortcutCodeOfEvent(event: Pick<ShortcutKeyEvent, "code" | "key">): string {
  const character = event.key ?? "";
  if (/^[a-z]$/i.test(character)) return `Key${character.toUpperCase()}`;
  if (/^[0-9]$/.test(character)) return `Digit${character}`;
  return CHARACTER_CODES[character] ?? (event.code || character);
}

export function chordOfEvent(event: ShortcutKeyEvent): ShortcutChord {
  return {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
    code: shortcutCodeOfEvent(event),
  };
}

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
]);

export function isModifierOnly(event: Pick<ShortcutKeyEvent, "code" | "key">): boolean {
  return (
    MODIFIER_CODES.has(event.code) || ["Control", "Alt", "Shift", "Meta"].includes(event.key ?? "")
  );
}

function movesCaret(key: ShortcutChord): boolean {
  return !key.ctrl && !key.meta && !key.shift && key.code.startsWith("Arrow");
}

export function shortcutMatches(event: ShortcutKeyEvent, key: ShortcutChord): boolean {
  if (event.isComposing === true || shortcutCodeOfEvent(event) !== key.code) return false;
  if (event.ctrlKey !== key.ctrl || event.altKey !== key.alt) return false;
  if (event.shiftKey !== key.shift || event.metaKey !== key.meta) return false;
  return !(movesCaret(key) && editableTarget(event.target));
}

export function parseShortcutOverrides(value: string | null): ShortcutOverrides {
  if (!value) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) return {};
  const overrides: ShortcutOverrides = {};
  for (const [name, entry] of Object.entries(parsed)) {
    const command = SHORTCUT_COMMANDS.find((candidate) => candidate === name);
    if (!command || typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.code !== "string") continue;
    const key: ShortcutChord = {
      ctrl: record.ctrl === true,
      alt: record.alt === true,
      shift: record.shift === true,
      meta: record.meta === true,
      code: record.code,
    };
    if (isValidShortcut(key)) overrides[command] = key;
  }
  return overrides;
}

export function serializeShortcutOverrides(overrides: ShortcutOverrides): string {
  const entries = SHORTCUT_COMMANDS.flatMap((command) => {
    const key = overrides[command];
    return key
      ? [
          [
            command,
            { ctrl: key.ctrl, alt: key.alt, shift: key.shift, meta: key.meta, code: key.code },
          ],
        ]
      : [];
  });
  return JSON.stringify(Object.fromEntries(entries));
}

const KEY_CAPS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  Tab: "Tab",
};

function keyCap(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return PUNCTUATION[code] ?? KEY_CAPS[code] ?? code;
}

/** The caps to draw for a chord: symbols on a Mac, names elsewhere. */
export function shortcutCaps(key: ShortcutChord, platform: ShortcutPlatform): string[] {
  const mac = platform === "darwin";
  const caps: string[] = [];
  if (key.ctrl) caps.push(mac ? "⌃" : "Ctrl");
  if (key.alt) caps.push(mac ? "⌥" : "Alt");
  if (key.shift) caps.push(mac ? "⇧" : "Shift");
  if (key.meta) caps.push(mac ? "⌘" : platform === "win32" ? "Win" : "Super");
  caps.push(keyCap(key.code));
  return caps;
}

export const SHORTCUTS_STORAGE_KEY = "althius.keyboardShortcuts";

export function shortcutEnvironment(
  nav: Pick<Navigator, "userAgent"> | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator,
  desktop = false,
): ShortcutEnvironment {
  const agent = nav?.userAgent ?? "";
  const platform: ShortcutPlatform = /Mac|iPhone|iPad/.test(agent)
    ? "darwin"
    : /Windows/.test(agent)
      ? "win32"
      : "linux";
  return { platform, browser: !desktop };
}
