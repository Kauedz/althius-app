import type { Bot } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { dockBots } from "./AgentDock";

vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));

const bot = (id: string, extra: Partial<Bot> = {}) =>
  ({ id, pinned: false, archivedAt: null, ...extra }) as Bot;

describe("dockBots", () => {
  it("puts pinned bots first and leaves archived ones out", () => {
    const shown = dockBots([
      bot("a"),
      bot("b", { pinned: true }),
      bot("c", { archivedAt: "2026-01-01T00:00:00.000Z" }),
      bot("d"),
    ]);
    expect(shown.map((item) => item.id)).toEqual(["b", "a", "d"]);
  });

  it("keeps the dock short", () => {
    const many = Array.from({ length: 10 }, (_, index) => bot(`bot${index}`));
    expect(dockBots(many)).toHaveLength(6);
  });
});
