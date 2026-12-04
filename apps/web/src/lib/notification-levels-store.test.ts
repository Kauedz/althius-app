import { afterEach, describe, expect, it } from "vitest";
import {
  eventNeedsUser,
  notificationLevelsAllow,
  setNotificationLevels,
} from "./notification-levels-store";

const reply = {
  type: "thread.message.created",
  payload: { role: "bot", blocks: [{ kind: "text", text: "Pronto" }] },
} as const;
const question = {
  type: "thread.message.created",
  payload: { role: "bot", blocks: [{ kind: "ask", question: "Qual?" }] },
} as const;

function settings(
  level: "all" | "needs-me" | "nothing",
  bots: { id: string; level: "all" | "needs-me" | "nothing" | null }[] = [],
) {
  return {
    level,
    muted: false,
    mutedUntil: null,
    bots: bots.map((bot) => ({ ...bot, name: bot.id, color: "#000" })),
  };
}

afterEach(() => setNotificationLevels(settings("all")));

describe("notification levels in the browser", () => {
  it("treats a question card or a waiting run as needing the person", () => {
    expect(eventNeedsUser(question as never)).toBe(true);
    expect(eventNeedsUser({ type: "run.waiting_input", payload: {} } as never)).toBe(true);
    expect(eventNeedsUser(reply as never)).toBe(false);
  });

  it("keeps today's behavior until levels load", () => {
    expect(notificationLevelsAllow(reply as never, "b")).toBe(true);
  });

  it("applies the space level and a bot's own level", () => {
    setNotificationLevels(settings("needs-me", [{ id: "loud", level: "all" }]));
    expect(notificationLevelsAllow(reply as never, "b")).toBe(false);
    expect(notificationLevelsAllow(question as never, "b")).toBe(true);
    expect(notificationLevelsAllow(reply as never, "loud")).toBe(true);
  });

  it("stays quiet while muted", () => {
    setNotificationLevels({ ...settings("all"), muted: true });
    expect(notificationLevelsAllow(question as never, "b")).toBe(false);
  });
});
