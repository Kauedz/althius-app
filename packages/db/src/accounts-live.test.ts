import { describe, expect, it } from "vitest";
import { createAccountEvents } from "./accounts-live.js";

function fakeFanout() {
  const subscribers = new Map<string, Set<(payload: string) => void>>();
  return {
    publish: async (topic: string, payload: string) => {
      for (const subscriber of subscribers.get(topic) ?? []) subscriber(payload);
    },
    subscribe: (topic: string, callback: (payload: string) => void) => {
      const set = subscribers.get(topic) ?? new Set();
      set.add(callback);
      subscribers.set(topic, set);
      return Promise.resolve(async () => {
        set.delete(callback);
      });
    },
  };
}

describe("createAccountEvents", () => {
  it("delivers a notify to a follower of the same space only", async () => {
    const events = createAccountEvents(fakeFanout() as never);
    const iterator = events.follow("space-1")[Symbol.asyncIterator]();
    const pending = iterator.next();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await events.notify("space-2");
    await events.notify("space-1");

    const first = await pending;
    expect(first.value).toMatchObject({ spaceId: "space-1" });
    await iterator.return?.(undefined);
  });

  it("does not throw without a realtime fanout", async () => {
    await expect(createAccountEvents().notify("space-1")).resolves.toBeUndefined();
  });
});
