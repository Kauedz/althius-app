import { describe, expect, it, vi } from "vitest";
import { handleMatrixTransaction } from "./appservice.js";

const message = (overrides: Record<string, unknown> = {}) => ({
  type: "m.room.message",
  event_id: "$e1",
  room_id: "!r:althius.local",
  sender: "@whatsapp_5511999998888:althius.local",
  content: { msgtype: "m.text", body: "Oi, pode ser!" },
  ...overrides,
});

function run(
  body: unknown,
  options: { authorization?: string | null; recordReply?: () => Promise<unknown> } = {},
) {
  const recordReply = vi.fn(options.recordReply ?? (async () => "recorded"));
  const result = handleMatrixTransaction({
    authorization:
      "authorization" in options ? (options.authorization ?? null) : "Bearer hs-secret",
    hsToken: "hs-secret",
    ownPrefix: "@althius_",
    body,
    db: { recordReply },
  });
  return { result, recordReply };
}

describe("handleMatrixTransaction", () => {
  it("refuses a transaction without the right token, before reading it", async () => {
    for (const authorization of [null, "Bearer wrong", "hs-secret", "Bearer hs-secre"]) {
      const { result, recordReply } = run({ events: [message()] }, { authorization });
      expect((await result).status).toBe(403);
      expect(recordReply).not.toHaveBeenCalled();
    }
  });

  it("records what someone else wrote in a room as a reply", async () => {
    const { result, recordReply } = run({ events: [message()] });
    expect(await result).toEqual({ status: 200, body: {} });
    expect(recordReply).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: "!r:althius.local",
        eventId: "$e1",
        text: "Oi, pode ser!",
      }),
    );
  });

  it("routes an unknown room to a connector, without sending it to the global line", async () => {
    const line = {
      userMxid: "whatsapp-line",
      ownsRoom: vi.fn(async () => false),
      receive: vi.fn(async () => {}),
      invited: vi.fn(async () => {}),
    };
    const connectors = { receive: vi.fn(async () => true) };
    const recordReply = vi.fn(async () => "unknown_room");
    const result = await handleMatrixTransaction({
      authorization: "Bearer hs-secret",
      hsToken: "hs-secret",
      ownPrefix: "@althius_",
      body: { events: [message()] },
      db: { recordReply },
      line,
      connectors,
    });
    expect(result.status).toBe(200);
    expect(connectors.receive).toHaveBeenCalledOnce();
    expect(line.receive).not.toHaveBeenCalled();
  });

  it("keeps global line rooms on the existing line inbound", async () => {
    const line = {
      userMxid: "whatsapp-line",
      ownsRoom: vi.fn(async () => true),
      receive: vi.fn(async () => {}),
      invited: vi.fn(async () => {}),
    };
    const connectors = { receive: vi.fn(async () => true) };
    await handleMatrixTransaction({
      authorization: "Bearer hs-secret",
      hsToken: "hs-secret",
      ownPrefix: "@althius_",
      body: { events: [message()] },
      db: { recordReply: async () => "unknown_room" },
      line,
      connectors,
    });
    expect(line.receive).toHaveBeenCalledOnce();
    expect(connectors.receive).not.toHaveBeenCalled();
  });

  it("does not take a message of an Althius user for a reply", async () => {
    const { result, recordReply } = run({
      events: [message({ sender: "@althius_u1:althius.local" })],
    });
    await result;
    expect(recordReply).not.toHaveBeenCalled();
  });

  it("does not take a notice of a bridge, a reaction or an unrelated event for a reply", async () => {
    const { result, recordReply } = run({
      events: [
        message({ content: { msgtype: "m.notice", body: "Connected" } }),
        message({ type: "m.reaction" }),
        message({ type: "m.room.member" }),
        message({ content: { msgtype: "m.image", body: "photo.png" } }),
        message({ event_id: undefined }),
        "not an event",
      ],
    });
    await result;
    expect(recordReply).not.toHaveBeenCalled();
  });

  it("marks the bridge's call notice as a call, and leaves its other notices out", async () => {
    const { result, recordReply } = run({
      events: [
        message({
          event_id: "$call",
          content: {
            msgtype: "m.text",
            body: "Incoming call. Use the WhatsApp app to answer.",
            "com.beeper.action_message": { type: "call" },
          },
        }),
        message({
          event_id: "$timer",
          content: {
            msgtype: "m.text",
            body: "Disappearing messages set to 90 days",
            "com.beeper.action_message": { type: "disappearing_timer" },
          },
        }),
      ],
    });
    await result;
    expect(recordReply).toHaveBeenCalledOnce();
    expect(recordReply).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "$call", call: true }),
    );
  });

  it("takes a voice message with where it is kept, its type and length", async () => {
    const { result, recordReply } = run({
      events: [
        message({
          event_id: "$voice",
          content: {
            msgtype: "m.audio",
            body: "Voice message.ogg",
            url: "mxc://althius.local/abc123",
            info: { mimetype: "audio/ogg; codecs=opus", duration: 29000 },
          },
        }),
      ],
    });
    await result;
    expect(recordReply).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "$voice",
        audio: {
          url: "mxc://althius.local/abc123",
          mimeType: "audio/ogg; codecs=opus",
          durationMs: 29000,
        },
      }),
    );
  });

  it("handles every event of a batch", async () => {
    const { result, recordReply } = run({
      events: [
        message(),
        message({ event_id: "$e2", content: { msgtype: "m.text", body: "E aí?" } }),
      ],
    });
    await result;
    expect(recordReply).toHaveBeenCalledTimes(2);
  });

  it("answers 400 when there are no events", async () => {
    expect((await run({}).result).status).toBe(400);
    expect((await run(null).result).status).toBe(400);
  });

  it("answers 500 when it cannot record, so the server sends the batch again", async () => {
    const { result } = run(
      { events: [message()] },
      {
        recordReply: async () => {
          throw new Error("database down");
        },
      },
    );
    expect((await result).status).toBe(500);
  });
});

describe("chats a bridge opens on its own", () => {
  const invite = (content: Record<string, unknown>, sender = "@whatsappbot:althius.local") => ({
    type: "m.room.member",
    room_id: "!new:althius.local",
    state_key: "@althius_u1:althius.local",
    sender,
    content: { membership: "invite", ...content },
  });
  const portals = (adopted: "adopted" | "unknown" = "unknown") => ({
    invited: vi.fn(async () => {}),
    adopt: vi.fn(async () => adopted),
  });
  const handle = (
    body: unknown,
    inbound: ReturnType<typeof portals>,
    recordReply: () => Promise<unknown> = async () => "recorded",
  ) =>
    handleMatrixTransaction({
      authorization: "Bearer hs-secret",
      hsToken: "hs-secret",
      ownPrefix: "@althius_",
      body,
      db: { recordReply },
      portals: inbound,
    });

  it("joins a one-to-one chat a bridge invited an Althius user to, and leaves groups alone", async () => {
    const inbound = portals();
    await handle(
      { events: [invite({ is_direct: true }), invite({}, "@someone:althius.local")] },
      inbound,
    );
    expect(inbound.invited).toHaveBeenCalledTimes(1);
    expect(inbound.invited).toHaveBeenCalledWith({
      roomId: "!new:althius.local",
      userMxid: "@althius_u1:althius.local",
      inviter: "@whatsappbot:althius.local",
    });
  });

  it("joins a WhatsApp chat when the bridge omits the direct-room marker", async () => {
    const inbound = portals();
    await handle({ events: [invite({})] }, inbound);
    expect(inbound.invited).toHaveBeenCalledWith({
      roomId: "!new:althius.local",
      userMxid: "@althius_u1:althius.local",
      inviter: "@whatsappbot:althius.local",
    });
  });

  it("does not fail the batch when a chat cannot be joined now", async () => {
    const inbound = portals();
    inbound.invited.mockRejectedValueOnce(new Error("down"));
    expect((await handle({ events: [invite({ is_direct: true })] }, inbound)).status).toBe(200);
  });

  it("ties a chat to its contact before giving a message up, and records it then", async () => {
    const inbound = portals("adopted");
    const recordReply = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce("unknown_room")
      .mockResolvedValueOnce("recorded");
    await handle({ events: [message()] }, inbound, recordReply);
    expect(inbound.adopt).toHaveBeenCalledWith("!r:althius.local");
    expect(recordReply).toHaveBeenCalledTimes(2);
  });

  it("gives a message up when its chat still cannot be told", async () => {
    const recordReply = vi.fn(async () => "unknown_room");
    await handle({ events: [message()] }, portals("unknown"), recordReply);
    expect(recordReply).toHaveBeenCalledTimes(1);
  });
});
