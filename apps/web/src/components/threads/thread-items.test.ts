import type { Topic } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { needsLook, shownThreads } from "./SidebarAgentThreads";
import { openTopicItems, topicThreadItem } from "./thread-items";
import type { ThreadItem } from "./thread-types";

const tag = vi.hoisted(
  () =>
    (strings: TemplateStringsArray, ...values: unknown[]) =>
      String.raw(strings, ...values),
);
vi.mock("@lingui/core/macro", () => ({ t: tag }));
vi.mock("@lingui/react/macro", () => ({ Trans: () => null, useLingui: () => ({ t: tag }) }));

function topic(id: string, patch: Partial<Topic> = {}): Topic {
  return {
    id,
    botId: "bot",
    title: `Topic ${id}`,
    titleSource: "auto",
    running: false,
    unread: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    closedAt: null,
    branch: null,
    ...patch,
  };
}

describe("topic thread items (OpenBot thread-items)", () => {
  it("maps a running topic to working and unread to one reply", () => {
    expect(topicThreadItem(topic("a", { running: true, unread: true }))).toEqual({
      id: "a",
      kind: "side",
      title: "Topic a",
      updatedAt: "2026-12-01T10:00:00.000Z",
      status: { kind: "working" },
      unread: 1,
    });
    expect(topicThreadItem(topic("b")).status).toEqual({ kind: "idle" });
    expect(topicThreadItem(topic("b")).unread).toBeUndefined();
  });

  it("lists open topics newest first", () => {
    const items = openTopicItems([
      topic("old", { updatedAt: "2026-12-01T09:00:00.000Z" }),
      topic("closed", { closedAt: "2026-12-02T00:00:00.000Z" }),
      topic("new", { updatedAt: "2026-12-02T09:00:00.000Z" }),
    ]);
    expect(items.map((item) => item.id)).toEqual(["new", "old"]);
  });
});

describe("sidebar topic list (OpenBot SidebarAgentThreads)", () => {
  const item = (id: string, patch: Partial<ThreadItem> = {}): ThreadItem => ({
    id,
    kind: "side",
    title: id,
    updatedAt: "2026-12-01T10:00:00.000Z",
    status: { kind: "idle" },
    ...patch,
  });

  it("a topic needs a look when it works or has unread replies", () => {
    expect(needsLook(item("a"))).toBe(false);
    expect(needsLook(item("a", { status: { kind: "working" } }))).toBe(true);
    expect(needsLook(item("a", { unread: 1 }))).toBe(true);
  });

  it("keeps the open topic among the shown ones", () => {
    const threads = ["a", "b", "c", "d", "e"].map((id) => item(id));
    expect(shownThreads(threads, undefined, 3).map((thread) => thread.id)).toEqual(["a", "b", "c"]);
    expect(shownThreads(threads, "e", 3).map((thread) => thread.id)).toEqual(["a", "b", "e"]);
    expect(shownThreads(threads, "b", 3).map((thread) => thread.id)).toEqual(["a", "b", "c"]);
  });
});
