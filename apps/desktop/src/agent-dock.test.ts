import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  agentDockAppPath,
  agentDockBounds,
  agentDockSize,
  agentDockUrl,
  readAgentDockOpen,
  writeAgentDockOpen,
} from "./agent-dock.js";

describe("agent dock", () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 };

  it("pins the dock to the bottom-right corner of the work area", () => {
    expect(agentDockBounds(workArea, { width: 72, height: 240 })).toEqual({
      x: 1440 - 72 - 12,
      y: 25 + 875 - 240 - 12,
      width: 72,
      height: 240,
    });
  });

  it("keeps an oversized dock on screen", () => {
    const small = { x: 100, y: 0, width: 400, height: 300 };
    const bounds = agentDockBounds(small, { width: 5000, height: 5000 });
    expect(bounds).toEqual({ x: 112, y: 12, width: 376, height: 276 });
  });

  it("accepts only finite positive sizes", () => {
    expect(agentDockSize({ width: 71.2, height: 240 })).toEqual({ width: 72, height: 240 });
    expect(agentDockSize(null)).toBeNull();
    expect(agentDockSize({ width: 0, height: 10 })).toBeNull();
    expect(agentDockSize({ width: Number.NaN, height: 10 })).toBeNull();
    expect(agentDockSize({ width: "10", height: 10 })).toBeNull();
  });

  it("loads the dock page from the app's own server", () => {
    expect(agentDockUrl("https://althius.example/app/bot_1?x=1")).toBe(
      "https://althius.example/dock",
    );
    expect(agentDockUrl("http://127.0.0.1:5173/")).toBe("http://127.0.0.1:5173/dock");
    expect(agentDockUrl("file:///index.html")).toBeNull();
    expect(agentDockUrl("not a url")).toBeNull();
  });

  it("opens only app routes in the app window", () => {
    expect(agentDockAppPath("/app/bot_1")).toBe("/app/bot_1");
    expect(agentDockAppPath("/app/bot_1?topic=t1")).toBe("/app/bot_1?topic=t1");
    expect(agentDockAppPath("/app")).toBe("/app");
    expect(agentDockAppPath("/application")).toBeNull();
    expect(agentDockAppPath("//evil.example/app")).toBeNull();
    expect(agentDockAppPath("/app/../sign-in")).toBeNull();
    expect(agentDockAppPath("https://evil.example/app")).toBeNull();
    expect(agentDockAppPath(42)).toBeNull();
  });

  it("remembers whether the dock was left open", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "agent-dock-"));
    try {
      expect(await readAgentDockOpen(dir)).toBe(false);
      await writeAgentDockOpen(dir, true);
      expect(await readAgentDockOpen(dir)).toBe(true);
      await writeFile(path.join(dir, "agent-dock.json"), "{broken", "utf8");
      expect(await readAgentDockOpen(dir)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
