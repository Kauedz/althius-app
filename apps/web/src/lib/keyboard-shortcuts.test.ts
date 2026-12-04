import { describe, expect, it } from "vitest";
import {
  chordOfEvent,
  defaultShortcut,
  parseShortcutOverrides,
  resolveShortcut,
  type ShortcutEnvironment,
  serializeShortcutOverrides,
  shortcutCaps,
  shortcutEnvironment,
  shortcutMatches,
  shortcutRefusal,
  withShortcut,
} from "./keyboard-shortcuts";

const windows: ShortcutEnvironment = { platform: "win32", browser: true };
const mac: ShortcutEnvironment = { platform: "darwin", browser: true };

function press(partial: Partial<KeyboardEvent> & { key: string; code: string }) {
  return { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...partial };
}

describe("keyboard shortcuts (OpenBot port)", () => {
  it("uses Ctrl on Windows and ⌘ on a Mac for the same command", () => {
    expect(defaultShortcut("globalSearch", windows)).toMatchObject({
      ctrl: true,
      meta: false,
      code: "KeyK",
    });
    expect(defaultShortcut("globalSearch", mac)).toMatchObject({
      ctrl: false,
      meta: true,
      code: "KeyK",
    });
    expect(shortcutCaps(defaultShortcut("newAgent", windows), "win32")).toEqual([
      "Ctrl",
      "Shift",
      "E",
    ]);
    expect(shortcutCaps(defaultShortcut("newAgent", mac), "darwin")).toEqual(["⇧", "⌘", "E"]);
  });

  it("matches by the letter typed, so other keyboard layouts keep working", () => {
    const search = defaultShortcut("globalSearch", windows);
    expect(shortcutMatches(press({ key: "k", code: "KeyK", ctrlKey: true }), search)).toBe(true);
    expect(shortcutMatches(press({ key: "k", code: "KeyV", ctrlKey: true }), search)).toBe(true);
    expect(
      shortcutMatches(press({ key: "k", code: "KeyK", ctrlKey: true, shiftKey: true }), search),
    ).toBe(false);
    expect(
      shortcutMatches(press({ key: "k", code: "KeyK", ctrlKey: true, isComposing: true }), search),
    ).toBe(false);
  });

  it("refuses chords without a modifier, browser chords and taken ones", () => {
    const plain = chordOfEvent(press({ key: "j", code: "KeyJ" }));
    expect(shortcutRefusal("newAgent", plain, {}, windows)).toEqual({ kind: "invalid" });
    const copy = chordOfEvent(press({ key: "c", code: "KeyC", ctrlKey: true }));
    expect(shortcutRefusal("newAgent", copy, {}, windows)).toEqual({ kind: "reserved" });
    const search = chordOfEvent(press({ key: "k", code: "KeyK", ctrlKey: true }));
    expect(shortcutRefusal("newAgent", search, {}, windows)).toEqual({
      kind: "taken",
      command: "globalSearch",
    });
    const settings = chordOfEvent(press({ key: ",", code: "Comma", ctrlKey: true, altKey: true }));
    expect(shortcutRefusal("newAgent", settings, {}, windows)).toBeNull();
    const free = chordOfEvent(press({ key: "j", code: "KeyJ", ctrlKey: true, shiftKey: true }));
    expect(shortcutRefusal("newAgent", free, {}, windows)).toBeNull();
  });

  it("saves, restores and drops bad overrides", () => {
    const free = chordOfEvent(press({ key: "j", code: "KeyJ", ctrlKey: true, shiftKey: true }));
    const overrides = withShortcut({}, "newAgent", free);
    expect(resolveShortcut("newAgent", overrides, windows)).toEqual(free);
    const stored = serializeShortcutOverrides(overrides);
    expect(parseShortcutOverrides(stored)).toEqual(overrides);
    expect(withShortcut(overrides, "newAgent", null)).toEqual({});
    expect(
      parseShortcutOverrides('{"newAgent":{"code":"KeyJ"},"nope":{"code":"KeyK","ctrl":true}}'),
    ).toEqual({});
    expect(parseShortcutOverrides("not json")).toEqual({});
  });

  it("knows the platform from the browser", () => {
    expect(
      shortcutEnvironment({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" }),
    ).toEqual(mac);
    expect(shortcutEnvironment({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" }, true)).toEqual({
      platform: "win32",
      browser: false,
    });
  });
});
