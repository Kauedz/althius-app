import { describe, expect, it } from "vitest";
import { WAITING_GROUP_KEY, withWaitingGroup } from "./space-sidebar";

const bot = (id: string, status?: string) => ({ kind: "bot" as const, chat: { id, status } });
const group = (key: string, bots: ReturnType<typeof bot>[]) => ({
  key,
  title: key,
  subtitle: undefined as string | undefined,
  sectionId: key.startsWith("section:") ? key.slice("section:".length) : null,
  canRenameSpace: true,
  canDeleteSpace: true,
  canOpenSpaceSettings: true,
  bots,
});

describe("waiting group (OpenBot SidebarWaitingGroup)", () => {
  it("moves chats that wait for the person into a group on top", () => {
    const result = withWaitingGroup(
      [
        group("pinned", [bot("a", "waiting_input"), bot("b")]),
        group("section:s", [bot("c", "waiting_input")]),
      ],
      "Precisa de você",
    );
    expect(result.map((g) => g.key)).toEqual([WAITING_GROUP_KEY, "pinned", "section:s"]);
    expect(result[0]?.bots.map((item) => item.chat.id)).toEqual(["a", "c"]);
    expect(result[0]?.title).toBe("Precisa de você");
    expect(result[0]?.canRenameSpace).toBe(false);
    expect(result[1]?.bots.map((item) => item.chat.id)).toEqual(["b"]);
  });

  it("drops a pinned list the move emptied but keeps sections", () => {
    const result = withWaitingGroup(
      [group("pinned", [bot("a", "waiting_input")]), group("section:s", [])],
      "Precisa de você",
    );
    expect(result.map((g) => g.key)).toEqual([WAITING_GROUP_KEY, "section:s"]);
  });

  it("changes nothing when no chat is waiting", () => {
    const groups = [group("pinned", [bot("a")])];
    expect(withWaitingGroup(groups, "x")).toBe(groups);
  });
});
