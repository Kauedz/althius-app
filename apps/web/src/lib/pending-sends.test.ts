import type { ThreadMessage } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import type { PendingSend } from "./pending-sends";
import {
  addPendingSend,
  confirmPendingSend,
  pendingSendsFor,
  removePendingSend,
  withPendingSends,
} from "./pending-sends";

const message = (id: string, role: ThreadMessage["role"], seq: number): ThreadMessage => ({
  id,
  threadId: "thread",
  seq,
  role,
  blocks: [{ kind: "text", text: id }],
  createdAt: "2026-11-11T12:00:00.000Z",
});

const send = (clientNonce: string, text: string, threadKey = "bot") => ({
  clientNonce,
  threadKey,
  text,
  createdAt: "2026-11-11T12:00:01.000Z",
});

describe("pending sends", () => {
  it("shows a sent message at once, after the messages already in the thread", () => {
    const messages = [message("m1", "user", 1), message("m2", "bot", 2)];
    const pending = addPendingSend([], messages, send("n1", "busque 10 empresas"));
    const shown = withPendingSends(messages, pendingSendsFor(pending, messages, "bot"), "thread");
    expect(shown.map((entry) => entry.id)).toEqual(["m1", "m2", "pending:n1"]);
    expect(shown.at(-1)).toMatchObject({
      role: "user",
      seq: 3,
      blocks: [{ kind: "text", text: "busque 10 empresas" }],
    });
  });

  it("drops the echo when the stored message arrives, so it never shows twice", () => {
    const before = [message("m1", "user", 1)];
    const pending = addPendingSend([], before, send("n1", "oi"));
    expect(pendingSendsFor(pending, before, "bot")).toHaveLength(1);
    const after = [...before, message("m2", "user", 2)];
    expect(pendingSendsFor(pending, after, "bot")).toHaveLength(0);
    // A bot reply alone does not confirm what the person wrote.
    expect(pendingSendsFor(pending, [...before, message("b1", "bot", 2)], "bot")).toHaveLength(1);
  });

  it("keeps a second message waiting for its own stored copy", () => {
    const messages = [message("m1", "user", 1)];
    let pending: PendingSend[] = addPendingSend([], messages, send("n1", "em Campinas"));
    pending = addPendingSend(pending, messages, send("n2", "na verdade, em Jundiaí"));
    const firstStored = [...messages, message("m2", "user", 2)];
    expect(pendingSendsFor(pending, firstStored, "bot").map((entry) => entry.clientNonce)).toEqual([
      "n2",
    ]);
    const bothStored = [...firstStored, message("m3", "user", 3)];
    expect(pendingSendsFor(pending, bothStored, "bot")).toEqual([]);
  });

  it("settles by the id of the stored message once the server answered", () => {
    // A thread that only keeps its newest messages can gain one and lose one at the same time.
    const window = [message("m2", "user", 2), message("stored", "user", 3)];
    const pending = confirmPendingSend(
      addPendingSend([], [message("m1", "user", 1), message("m2", "user", 2)], send("n1", "oi")),
      "n1",
      "stored",
    );
    expect(pendingSendsFor(pending, window, "bot")).toEqual([]);
  });

  it("forgets a send that failed", () => {
    const pending = addPendingSend([], [], send("n1", "oi"));
    expect(removePendingSend(pending, "n1")).toEqual([]);
  });

  it("only shows a send in the thread it was written to", () => {
    const pending = addPendingSend([], [], send("n1", "oi", "bot-a"));
    expect(pendingSendsFor(pending, [], "bot-b")).toEqual([]);
    expect(pendingSendsFor(pending, [], undefined)).toEqual([]);
  });
});
