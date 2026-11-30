import type { MessageBlock } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { continuedMessageIds } from "./message-runs.js";
import type { ThreadItem } from "./voice-chat-groups.js";

type Message = {
  id: string;
  role: string;
  botId?: string;
  createdAt?: string;
  blocks: MessageBlock[];
};

const text = (value: string): MessageBlock[] => [{ kind: "text", text: value }];
const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 9, minute)).toISOString();
const bot = (id: string, minute: number, botId = "chief"): Message => ({
  id,
  role: "bot",
  botId,
  createdAt: at(minute),
  blocks: text(id),
});
const user = (id: string, minute: number): Message => ({
  id,
  role: "user",
  createdAt: at(minute),
  blocks: text(id),
});
const items = (...messages: Message[]): ThreadItem<Message>[] =>
  messages.map((message) => ({ kind: "message", message }));

const run = (list: ThreadItem<Message>[], breaks: string[] = []) =>
  [...continuedMessageIds(list, { breaks: new Set(breaks), shown: () => true })].sort();

describe("continuedMessageIds", () => {
  it("joins messages the same bot sends one after another", () => {
    expect(run(items(bot("a", 0), bot("b", 1), bot("c", 2)))).toEqual(["b", "c"]);
  });

  it("starts a new run when the author changes", () => {
    expect(run(items(bot("a", 0), user("b", 1), user("c", 1), bot("d", 2, "scout")))).toEqual([
      "c",
    ]);
  });

  it("starts a new run after a pause, a time separator or the unread line", () => {
    expect(run(items(bot("a", 0), bot("b", 9)))).toEqual([]);
    expect(run(items(bot("a", 0), bot("b", 1)), ["b"])).toEqual([]);
  });

  it("skips messages the list does not draw, and a voice chat card ends the run", () => {
    const hidden = bot("hidden", 1);
    const list = items(bot("a", 0), hidden, bot("b", 2));
    expect([
      ...continuedMessageIds(list, { breaks: new Set(), shown: (message) => message !== hidden }),
    ]).toEqual(["b"]);
    const withCall: ThreadItem<Message>[] = [
      ...items(bot("a", 0)),
      { kind: "voiceChat", key: "call:1", callId: "1", messages: [] },
      ...items(bot("b", 1)),
    ];
    expect(run(withCall)).toEqual([]);
  });

  it("keeps two people's messages apart in a shared chat", () => {
    const list = items(user("a", 0), user("b", 1));
    const authors: Record<string, string> = { a: "Ana", b: "Bruno" };
    expect([
      ...continuedMessageIds(list, {
        breaks: new Set(),
        shown: () => true,
        authorOf: (message) => authors[message.id],
      }),
    ]).toEqual([]);
  });
});
