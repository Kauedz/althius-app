import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  overlayAppPath,
  overlayBounds,
  overlayKind,
  overlaySize,
  overlayUrl,
  readOverlayPreferences,
  writeOverlayPreferences,
} from "./desktop-overlays.js";

describe("desktop overlays", () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 };

  it("pins the dock to the bottom-right corner of the work area", () => {
    expect(overlayBounds("dock", workArea, { width: 72, height: 240 })).toEqual({
      x: 1440 - 72 - 12,
      y: 25 + 875 - 240 - 12,
      width: 72,
      height: 240,
    });
  });

  it("hangs the island from the top edge, centered", () => {
    expect(overlayBounds("island", workArea, { width: 300, height: 48 })).toEqual({
      x: 570,
      y: 31,
      width: 300,
      height: 48,
    });
  });

  it("keeps an oversized overlay on screen", () => {
    const small = { x: 100, y: 0, width: 400, height: 300 };
    expect(overlayBounds("dock", small, { width: 5000, height: 5000 })).toEqual({
      x: 112,
      y: 12,
      width: 376,
      height: 276,
    });
    expect(overlayBounds("island", workArea, { width: 5000, height: 5000 })).toMatchObject({
      width: 560,
      height: 240,
    });
  });

  it("knows only its own overlay kinds", () => {
    expect(overlayKind("dock")).toBe("dock");
    expect(overlayKind("island")).toBe("island");
    expect(overlayKind("main")).toBeNull();
    expect(overlayKind(undefined)).toBeNull();
  });

  it("accepts only finite positive sizes", () => {
    expect(overlaySize({ width: 71.2, height: 240 })).toEqual({ width: 72, height: 240 });
    expect(overlaySize(null)).toBeNull();
    expect(overlaySize({ width: 0, height: 10 })).toBeNull();
    expect(overlaySize({ width: Number.NaN, height: 10 })).toBeNull();
    expect(overlaySize({ width: "10", height: 10 })).toBeNull();
  });

  it("loads each overlay page from the app's own server", () => {
    expect(overlayUrl("dock", "https://althius.example/app/bot_1?x=1")).toBe(
      "https://althius.example/dock",
    );
    expect(overlayUrl("island", "http://127.0.0.1:5173/")).toBe("http://127.0.0.1:5173/island");
    expect(overlayUrl("dock", "file:///index.html")).toBeNull();
    expect(overlayUrl("dock", "not a url")).toBeNull();
  });

  it("opens only app routes in the app window", () => {
    expect(overlayAppPath("/app/bot_1")).toBe("/app/bot_1");
    expect(overlayAppPath("/app/bot_1?topic=t1")).toBe("/app/bot_1?topic=t1");
    expect(overlayAppPath("/app")).toBe("/app");
    expect(overlayAppPath("/application")).toBeNull();
    expect(overlayAppPath("//evil.example/app")).toBeNull();
    expect(overlayAppPath("/app/../sign-in")).toBeNull();
    expect(overlayAppPath("https://evil.example/app")).toBeNull();
    expect(overlayAppPath(42)).toBeNull();
  });

  it("remembers which overlays were left on", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "desktop-overlays-"));
    try {
      expect(await readOverlayPreferences(dir)).toEqual({ dock: false, island: false });
      await writeOverlayPreferences(dir, { dock: false, island: true });
      expect(await readOverlayPreferences(dir)).toEqual({ dock: false, island: true });
      await writeFile(path.join(dir, "desktop-overlays.json"), "{broken", "utf8");
      expect(await readOverlayPreferences(dir)).toEqual({ dock: false, island: false });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
