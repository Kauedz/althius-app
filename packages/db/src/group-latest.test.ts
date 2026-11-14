import type { GroupPerson } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { latestOfGroup } from "./group-latest.js";

const people: GroupPerson[] = [
  { userId: "owner", name: "Kauê Zanato", image: null },
  { userId: "ana", name: "Ana Souza", image: null },
];
const say = (text: string, authorUserId: string | null) => ({
  role: "user",
  authorUserId,
  blocks: [{ kind: "text", text }],
});

describe("latestOfGroup", () => {
  it("says a colleague's message names you when it carries your @name", () => {
    expect(latestOfGroup(say("Oi @Ana Souza, vê isso?", "owner"), people, "ana")).toEqual({
      authorName: "Kauê Zanato",
      byYou: false,
      mentionsYou: true,
    });
  });

  it("counts @everyone, but not a name that only starts like yours", () => {
    expect(latestOfGroup(say("@everyone reunião", "owner"), people, "ana")?.mentionsYou).toBe(true);
    expect(latestOfGroup(say("@Ana Souzamaria", "owner"), people, "ana")?.mentionsYou).toBe(false);
    expect(latestOfGroup(say("fala com a Ana Souza", "owner"), people, "ana")?.mentionsYou).toBe(
      false,
    );
  });

  it("never says your own message names you", () => {
    expect(latestOfGroup(say("@everyone", "ana"), people, "ana")).toMatchObject({
      byYou: true,
      mentionsYou: false,
    });
  });

  it("gives a message with no author to the creator", () => {
    expect(latestOfGroup(say("antes de compartilhar", null), people, "ana")?.authorName).toBe(
      "Kauê Zanato",
    );
  });

  it("has nothing for a bot's message, a group of one person, or no viewer", () => {
    expect(
      latestOfGroup({ role: "bot", authorUserId: null, blocks: [] }, people, "ana"),
    ).toBeNull();
    expect(latestOfGroup(say("oi", "owner"), [], "owner")).toBeNull();
    expect(latestOfGroup(say("oi", "owner"), people, undefined)).toBeNull();
    expect(latestOfGroup(undefined, people, "ana")).toBeNull();
  });
});
