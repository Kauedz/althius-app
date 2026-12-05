// Copiado do OpenBot: src/renderer/src/features/agent-threads/agent-thread-tabs.ts -> apps/web/src/lib/agent-thread-tabs.test.ts
import { describe, expect, it } from "vitest";
import { DRAFT_THREAD_ID, MAIN_THREAD_ID } from "../components/threads/thread-types";
import { createAgentThreadTabs, type TabTopic } from "./agent-thread-tabs";
import { readThreadTabs } from "./thread-tabs-storage";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function setup(initial: Record<string, TabTopic[] | undefined> = {}) {
  const topics = new Map(Object.entries(initial));
  const storage = memoryStorage();
  const store = createAgentThreadTabs({
    serverId: () => "space-1",
    topics: (agentId) => topics.get(agentId),
    storage,
  });
  const openTopic = (id: string): TabTopic => ({ id, closedAt: null });
  return { store, storage, topics, openTopic };
}

describe("agent thread tabs (OpenBot agent-thread-tabs)", () => {
  it("opens topics as tabs after the main chat and persists them", () => {
    const { store, storage } = setup({
      bot: [
        { id: "a", closedAt: null },
        { id: "b", closedAt: null },
      ],
    });
    store.open("bot", "a");
    store.open("bot", "b");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a", "b"]);
    expect(store.activeId("bot")).toBe("b");
    expect(store.topicId("bot")).toBe("b");
    expect(readThreadTabs(storage)["space-1"]?.bot).toEqual({
      open: ["a", "b"],
      active: "b",
      side: [],
    });
  });

  it("closing the active tab selects the tab before it", () => {
    const { store } = setup({
      bot: [
        { id: "a", closedAt: null },
        { id: "b", closedAt: null },
      ],
    });
    store.open("bot", "a");
    store.open("bot", "b");
    store.close("bot", "b");
    expect(store.activeId("bot")).toBe("a");
    store.close("bot", "a");
    expect(store.activeId("bot")).toBe(MAIN_THREAD_ID);
    expect(store.topicId("bot")).toBeUndefined();
  });

  it("closes other tabs and tabs to the right", () => {
    const ids = ["a", "b", "c"];
    const { store } = setup({ bot: ids.map((id) => ({ id, closedAt: null })) });
    for (const id of ids) store.open("bot", id);
    store.closeToTheRight("bot", "a");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a"]);
    expect(store.activeId("bot")).toBe("a");
    for (const id of ids) store.open("bot", id);
    store.closeOthers("bot", "b");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "b"]);
  });

  it("moves a tab", () => {
    const ids = ["a", "b", "c"];
    const { store } = setup({ bot: ids.map((id) => ({ id, closedAt: null })) });
    for (const id of ids) store.open("bot", id);
    store.move("bot", "c", 0);
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "c", "a", "b"]);
  });

  it("a draft tab turns into the topic its first message started", () => {
    const { store, topics } = setup({ bot: [] });
    store.startNew("bot");
    expect(store.activeId("bot")).toBe(DRAFT_THREAD_ID);
    expect(store.topicId("bot")).toBeUndefined();
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, DRAFT_THREAD_ID]);
    topics.set("bot", [{ id: "new", closedAt: null }]);
    store.started("bot", "new");
    expect(store.hasDraft("bot")).toBe(false);
    expect(store.activeId("bot")).toBe("new");
  });

  it("a branch opens right after its source tab", () => {
    const { store, topics } = setup({
      bot: [
        { id: "a", closedAt: null },
        { id: "b", closedAt: null },
      ],
    });
    store.open("bot", "a");
    store.open("bot", "b");
    topics.set("bot", [...(topics.get("bot") ?? []), { id: "a2", closedAt: null }]);
    store.branched("bot", "a", "a2");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a", "a2", "b"]);
    expect(store.activeId("bot")).toBe("a2");
    topics.set("bot", [...(topics.get("bot") ?? []), { id: "m", closedAt: null }]);
    store.branched("bot", null, "m");
    expect(store.tabOrder("bot").at(-1)).toBe("m");
  });

  it("drops tabs of archived or missing topics once the topics load", () => {
    const { store, topics } = setup({
      bot: [
        { id: "a", closedAt: null },
        { id: "b", closedAt: null },
      ],
    });
    store.open("bot", "a");
    store.open("bot", "b");
    topics.set("bot", [
      { id: "a", closedAt: null },
      { id: "b", closedAt: "2026-12-03T10:00:00.000Z" },
    ]);
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a"]);
    expect(store.activeId("bot")).toBe(MAIN_THREAD_ID);
    store.archived("bot", "a");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID]);
  });

  it("trusts the stored tab before the topics have loaded", () => {
    const first = setup({ bot: [{ id: "a", closedAt: null }] });
    first.store.open("bot", "a");
    const reloaded = createAgentThreadTabs({
      serverId: () => "space-1",
      topics: () => undefined,
      storage: first.storage,
    });
    expect(reloaded.activeId("bot")).toBe("a");
    expect(reloaded.topicId("bot")).toBe("a");
  });

  it("notifies subscribers on every change", () => {
    const { store } = setup({ bot: [{ id: "a", closedAt: null }] });
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });
    const before = store.version();
    store.open("bot", "a");
    expect(calls).toBeGreaterThan(0);
    expect(store.version()).toBeGreaterThan(before);
    stop();
  });

  it("moves an open topic to the side and keeps the chat on the previous tab", () => {
    const { store, storage } = setup({ bot: [{ id: "a", closedAt: null }, { id: "b", closedAt: null }] });
    store.open("bot", "a");
    store.open("bot", "b");
    store.toSide("bot", "b");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a"]);
    expect(store.activeId("bot")).toBe("a");
    expect(store.sideIds("bot")).toEqual(["b"]);
    expect(readThreadTabs(storage)["space-1"]?.bot?.side).toEqual(["b"]);
  });

  it("brings a side topic back to the chat and makes it active", () => {
    const { store } = setup({ bot: [{ id: "a", closedAt: null }] });
    store.open("bot", "a");
    store.toSide("bot", "a");
    store.toChat("bot", "a");
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a"]);
    expect(store.activeId("bot")).toBe("a");
    expect(store.sideIds("bot")).toEqual([]);
  });

  it("closes only the side panel without changing the chat", () => {
    const { store } = setup({ bot: [{ id: "a", closedAt: null }, { id: "b", closedAt: null }] });
    store.open("bot", "a");
    store.open("bot", "b");
    store.toSide("bot", "b");
    store.closeSide("bot", "b");
    expect(store.activeId("bot")).toBe("a");
    expect(store.sideIds("bot")).toEqual([]);
    expect(store.tabOrder("bot")).toEqual([MAIN_THREAD_ID, "a"]);
  });
});
