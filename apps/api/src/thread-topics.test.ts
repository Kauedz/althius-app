import { describe, expect, it } from "vitest";
import { copyBranchMessages, messageText, publicTopic } from "./thread-topics.js";

const at = (minute: number) => new Date(Date.UTC(2027, 0, 20, 12, minute));

describe("copyBranchMessages (OpenBot agent-thread-store)", () => {
  it("gives every copy a new id, renumbers from zero and points replies at the copies", () => {
    const rows = [
      {
        id: "m1",
        seq: 4,
        role: "user",
        blocks: [{ kind: "text", text: "oi" }],
        botId: null,
        authorUserId: null,
        replyToMessageId: null,
        replyQuote: null,
        createdAt: at(1),
      },
      {
        id: "m2",
        seq: 5,
        role: "bot",
        blocks: [{ kind: "text", text: "olá" }],
        botId: "b",
        authorUserId: null,
        replyToMessageId: "m1",
        replyQuote: "oi",
        createdAt: at(2),
      },
      {
        id: "m3",
        seq: 6,
        role: "user",
        blocks: [],
        botId: null,
        authorUserId: null,
        replyToMessageId: "elsewhere",
        replyQuote: null,
        createdAt: at(3),
      },
    ];
    const copies = copyBranchMessages(rows);
    expect(copies.map((copy) => copy.seq)).toEqual([0, 1, 2]);
    expect(new Set(copies.map((copy) => copy.id)).size).toBe(3);
    expect(copies.some((copy) => rows.some((row) => row.id === copy.id))).toBe(false);
    expect(copies[1]?.replyToMessageId).toBe(copies[0]?.id);
    expect(copies[1]?.replyQuote).toBe("oi");
    expect(copies[2]).not.toHaveProperty("replyToMessageId");
    expect(copies[0]?.createdAt).toEqual(at(1));
    // The copy is deep: changing it leaves the source alone.
    (copies[0]!.blocks as Array<{ text: string }>)[0]!.text = "mudou";
    expect((rows[0]!.blocks as Array<{ text: string }>)[0]!.text).toBe("oi");
  });
});

describe("messageText", () => {
  it("reads the first text block", () => {
    expect(messageText([{ kind: "image" }, { kind: "text", text: "Leads em SP" }])).toBe(
      "Leads em SP",
    );
    expect(messageText(undefined)).toBe("");
  });
});

describe("publicTopic", () => {
  const base = {
    id: "t1",
    topicBotId: "b1",
    topicTitle: "Leads",
    topicTitleSource: "auto",
    topicUpdatedAt: at(5),
    topicArchivedAt: null,
    createdAt: at(0),
    unread: false,
    branchSourceThreadId: null,
    branchSourceMessageId: null,
    branchThroughMessageId: null,
    branchSourceThread: null,
    runs: [],
    messages: [],
  };

  it("uses the newest message as the last activity", () => {
    expect(publicTopic({ ...base, messages: [{ createdAt: at(9) }] }).updatedAt).toBe(
      at(9).toISOString(),
    );
    expect(publicTopic(base).updatedAt).toBe(at(5).toISOString());
    expect(publicTopic({ ...base, runs: [{ id: "r" }] }).running).toBe(true);
    // A topic is never older than its row, even when the clock stamp came first.
    expect(publicTopic({ ...base, topicUpdatedAt: new Date(at(0).getTime() - 5) }).updatedAt).toBe(
      at(0).toISOString(),
    );
  });

  it("names the main chat as a null source, and a topic by its title", () => {
    const fromMain = publicTopic({
      ...base,
      branchSourceThreadId: "main",
      branchSourceMessageId: "m2",
      branchThroughMessageId: "c2",
      branchSourceThread: { botId: "b1", topicTitle: null },
    });
    expect(fromMain.branch).toEqual({
      sourceTopicId: null,
      sourceTitle: null,
      sourceMessageId: "m2",
      throughMessageId: "c2",
    });
    const fromTopic = publicTopic({
      ...base,
      branchSourceThreadId: "t0",
      branchSourceMessageId: "m2",
      branchThroughMessageId: "c2",
      branchSourceThread: { botId: null, topicTitle: "Origem" },
    });
    expect(fromTopic.branch).toEqual({
      sourceTopicId: "t0",
      sourceTitle: "Origem",
      sourceMessageId: "m2",
      throughMessageId: "c2",
    });
  });
});
