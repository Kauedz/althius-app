import type { MatrixReply } from "@althius/adapters";
import { describe, expect, it, vi } from "vitest";
import { createConnectorInbound } from "./connector-inbound.js";

const reply = (roomId: string, sender = "@whatsapp_5511988887777:hs", eventId = "$event") =>
  ({ roomId, sender, eventId, text: "oi" }) satisfies MatrixReply;

function setup(
  input: {
    mode?: string;
    allowedSenders?: Array<{ kind: string; senderId: string; name: string; readOnly: boolean }>;
    statusReactions?: boolean;
    rooms?: string[];
    members?: string[];
    state?: unknown[];
  } = {},
) {
  const matrix = {
    joinedRooms: vi.fn(async () => input.rooms ?? ["!room:hs"]),
    joinedMembers: vi.fn(async () => input.members ?? []),
    roomState: vi.fn(async () => input.state ?? []),
    sendReaction: vi.fn(async () => undefined),
  };
  const dispatch = vi.fn(async () => undefined);
  const pair = vi.fn(async () => undefined);
  const rememberEvent = vi.fn();
  const receive = createConnectorInbound({
    matrix,
    matrixUserId: () => "@althius_link:hs",
    loadLinks: async () => [
      {
        id: "link",
        userId: "user",
        spaceId: "space",
        mode: input.mode ?? "bot_only",
        loginId: "5511999990000",
        address: null,
        statusReactions: input.statusReactions ?? true,
        allowedSenders: input.allowedSenders ?? [],
      },
    ],
    dispatch,
    pair,
    rememberEvent,
  });
  return { receive, matrix, dispatch, pair, rememberEvent };
}

describe("connector WhatsApp inbound", () => {
  it("pairs an unknown sender in bot_only mode without dispatching", async () => {
    const f = setup();
    await expect(f.receive(reply("!room:hs"))).resolves.toBe(true);
    expect(f.pair).toHaveBeenCalledTimes(1);
    expect(f.pair).toHaveBeenCalledWith("space", "link", "5511988887777", "5511988887777");
    expect(f.dispatch).not.toHaveBeenCalled();
  });

  it("dispatches a permitted personal contact to a direct connector thread", async () => {
    const f = setup({
      mode: "personal",
      allowedSenders: [
        { kind: "contact", senderId: "5511988887777", name: "Contato", readOnly: false },
      ],
    });
    await f.receive(reply("!room:hs"));
    expect(f.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "whatsapp:connector:%40althius_link%3Ahs:!room%3Ahs",
        isDirect: true,
      }),
    );
  });

  it("ignores an unknown sender in personal mode", async () => {
    const f = setup({ mode: "personal" });
    await f.receive(reply("!room:hs"));
    expect(f.dispatch).not.toHaveBeenCalled();
    expect(f.pair).not.toHaveBeenCalled();
  });

  it("allows configured groups and ignores other groups", async () => {
    const state = [
      { type: "m.bridge", content: { channel: { id: "120355512345678901@g.us", name: "Equipe" } } },
    ];
    const allowed = setup({
      mode: "personal",
      state,
      allowedSenders: [
        { kind: "group", senderId: "120355512345678901@g.us", name: "Equipe", readOnly: false },
      ],
    });
    await allowed.receive(reply("!room:hs"));
    expect(allowed.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ isDirect: false, channelName: "Equipe" }),
    );
    const denied = setup({ mode: "bot_only", state });
    await denied.receive(reply("!room:hs"));
    expect(denied.dispatch).not.toHaveBeenCalled();
    expect(denied.pair).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "handles status reactions when configured as %s",
    async (statusReactions) => {
      const f = setup({
        mode: "personal",
        statusReactions,
        allowedSenders: [
          { kind: "contact", senderId: "5511988887777", name: "Contato", readOnly: false },
        ],
      });
      await f.receive(reply("!room:hs"));
      expect(f.rememberEvent).toHaveBeenCalledWith(expect.any(String), "$event", statusReactions);
      expect(f.matrix.sendReaction).toHaveBeenCalledTimes(statusReactions ? 1 : 0);
      if (statusReactions)
        expect(f.matrix.sendReaction).toHaveBeenCalledWith(
          "@althius_link:hs",
          "!room:hs",
          "$event",
          "👀",
          expect.any(String),
        );
    },
  );

  it("returns false when the room belongs to no link", async () => {
    const f = setup({ rooms: [] });
    await expect(f.receive(reply("!elsewhere:hs"))).resolves.toBe(false);
  });

  it("does not create a pairing request for a hidden LID sender", async () => {
    const f = setup({ members: ["@whatsapp_lid-123:hs"] });
    await f.receive(reply("!room:hs", "@whatsapp_lid-123:hs"));
    expect(f.pair).not.toHaveBeenCalled();
    expect(f.dispatch).not.toHaveBeenCalled();
  });
});
