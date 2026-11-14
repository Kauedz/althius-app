import type { Group } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { groupMentionsYou } from "./use-group-notices";

const group = (updatedAt: string, latest: Group["latest"]): Group =>
  ({ id: "g1", name: "Equipe", updatedAt, latest }) as Group;
const said = (mentionsYou: boolean, byYou = false): Group["latest"] => ({
  authorName: "Ana",
  byYou,
  mentionsYou,
});

describe("groupMentionsYou", () => {
  const before = group("2026-11-14T10:00:00.000Z", null);

  it("is news when a newer message from someone else names you", () => {
    expect(groupMentionsYou(before, group("2026-11-14T10:05:00.000Z", said(true)))).toBe(true);
  });

  it("is nothing for a message that does not name you, or one you wrote", () => {
    expect(groupMentionsYou(before, group("2026-11-14T10:05:00.000Z", said(false)))).toBe(false);
    expect(groupMentionsYou(before, group("2026-11-14T10:05:00.000Z", said(true, true)))).toBe(
      false,
    );
  });

  it("is nothing when the group did not change, or was not seen before", () => {
    expect(groupMentionsYou(before, group("2026-11-14T10:00:00.000Z", said(true)))).toBe(false);
    expect(groupMentionsYou(undefined, group("2026-11-14T10:05:00.000Z", said(true)))).toBe(false);
  });
});
