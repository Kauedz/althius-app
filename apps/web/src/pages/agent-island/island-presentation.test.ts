import type { Bot } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { islandMessageKey, islandPresentation } from "./island-presentation";

const bot = (id: string, extra: Partial<Bot> = {}) =>
  ({
    id,
    name: id,
    status: "completed",
    unread: false,
    preview: "",
    archivedAt: null,
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...extra,
  }) as Bot;

describe("islandPresentation", () => {
  it("hides when nothing is happening", () => {
    expect(islandPresentation([bot("a"), bot("b")])).toEqual({ mode: "idle" });
  });

  it("puts a bot that needs the person before everything else", () => {
    const shown = islandPresentation([
      bot("busy", { status: "running" }),
      bot("asks", { status: "waiting_input" }),
      bot("takeover", { status: "waiting_takeover" }),
      bot("broke", { status: "failed", unread: true }),
    ]);
    expect(shown).toMatchObject({ mode: "needsYou", bot: { id: "asks" }, more: 1 });
  });

  it("shows an unseen failure before work in progress, and forgets a seen one", () => {
    expect(
      islandPresentation([
        bot("busy", { status: "running" }),
        bot("broke", { status: "failed", unread: true }),
      ]),
    ).toMatchObject({ mode: "failed", bot: { id: "broke" } });
    expect(islandPresentation([bot("broke", { status: "failed" })])).toEqual({ mode: "idle" });
  });

  it("lists up to three working bots", () => {
    const shown = islandPresentation(
      ["queued", "leased", "running", "running"].map((status, index) =>
        bot(`w${index}`, { status }),
      ),
    );
    expect(shown.mode).toBe("working");
    expect(shown.mode === "working" && shown.bots.map((item) => item.id)).toEqual([
      "w0",
      "w1",
      "w2",
    ]);
  });

  it("shows the newest unread reply until it is dismissed", () => {
    const older = bot("older", { unread: true, preview: "Old", updatedAt: "2026-12-01T09:00:00Z" });
    const newer = bot("newer", { unread: true, preview: "New", updatedAt: "2026-12-01T11:00:00Z" });
    const shown = islandPresentation([older, newer]);
    expect(shown).toMatchObject({ mode: "message", bot: { id: "newer" } });
    const next = islandPresentation([older, newer], new Set([islandMessageKey(newer)]));
    expect(next).toMatchObject({ mode: "message", bot: { id: "older" } });
  });

  it("never shows archived bots or empty replies", () => {
    expect(
      islandPresentation([
        bot("gone", { status: "running", archivedAt: "2026-11-01T00:00:00Z" }),
        bot("blank", { unread: true, preview: "  " }),
      ]),
    ).toEqual({ mode: "idle" });
  });
});
