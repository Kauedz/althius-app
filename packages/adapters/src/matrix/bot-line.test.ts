import { describe, expect, it, vi } from "vitest";
import {
  combineMessagingSurfaces,
  emptyMessagingSurface,
} from "../reloadable-messaging-surface.js";
import { handleMatrixTransaction } from "./appservice.js";
import {
  MATRIX_LINE_USER,
  MatrixLineSurface,
  whatsappAddressOf,
  whatsappLineSurfaces,
} from "./bot-line.js";
import type { MatrixClient } from "./client.js";

const LINE_MXID = "@althius_whatsappline:althius.local";

function client(joined: string[] = ["!line:althius.local"]) {
  return {
    userMxid: vi.fn((userId: string) =>
      userId === MATRIX_LINE_USER ? LINE_MXID : `@althius_${userId}:althius.local`,
    ),
    joinedRooms: vi.fn(async () => joined),
    joinRoom: vi.fn(async () => undefined),
    sendText: vi.fn(async () => undefined),
    sendReaction: vi.fn(async () => undefined),
    startChat: vi.fn(async () => ({ roomId: "!new:althius.local" })),
  } as unknown as MatrixClient & {
    joinedRooms: ReturnType<typeof vi.fn>;
    joinRoom: ReturnType<typeof vi.fn>;
    sendText: ReturnType<typeof vi.fn>;
    sendReaction: ReturnType<typeof vi.fn>;
    startChat: ReturnType<typeof vi.fn>;
  };
}

const reply = (roomId: string, text = "ABCD-2345") => ({
  roomId,
  eventId: `$${roomId}-1`,
  text,
  sender: "@whatsapp_5511988887777:althius.local",
});

describe("the WhatsApp line for talking to bots", () => {
  it("hands a message of the line's rooms to the bot as a direct conversation, from the person's number", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({
      client: matrix,
      loginId: "5511999990000",
      address: "5511999990000",
    });
    const sink = vi.fn(async () => undefined);
    line.onInbound(sink);
    await line.receive(reply("!line:althius.local"));
    expect(sink).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "message",
        provider: "whatsapp",
        isDirect: true,
        from: "5511988887777",
        content: "ABCD-2345",
        threadId: `whatsapp:${encodeURIComponent("!line:althius.local")}`,
      }),
    );
    expect(line.platforms()).toEqual([
      expect.objectContaining({ provider: "whatsapp", address: "5511999990000" }),
    ]);
  });

  it("leaves alone a room the line is not in, such as a chat of someone's own WhatsApp", async () => {
    const matrix = client([]);
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const sink = vi.fn(async () => undefined);
    line.onInbound(sink);
    await line.receive(reply("!someone-else:althius.local"));
    expect(sink).not.toHaveBeenCalled();
  });

  it("joins a room it is invited to, so its messages arrive", async () => {
    const matrix = client([]);
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const sink = vi.fn(async () => undefined);
    line.onInbound(sink);
    await line.invited("!fresh:althius.local");
    expect(matrix.joinRoom).toHaveBeenCalledWith(MATRIX_LINE_USER, "!fresh:althius.local");
    await line.receive(reply("!fresh:althius.local"));
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it("answers in the same room, as the line's user", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const threadId = `whatsapp:${encodeURIComponent("!line:althius.local")}`;
    const sent = await line.sendToThread(
      { threadId, body: "Oi! Já procurei as empresas.", idempotencyKey: "k1" },
      {} as never,
    );
    expect(matrix.sendText).toHaveBeenCalledWith(
      MATRIX_LINE_USER,
      "!line:althius.local",
      "Oi! Já procurei as empresas.",
      "k1",
    );
    expect(sent).toEqual({ handle: "k1" });
  });

  it("answers connector rooms as that connector's Matrix user", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const threadId = `whatsapp:connector:${encodeURIComponent("u1-cn-link1")}:${encodeURIComponent("!private:althius.local")}`;
    await line.sendToThread({ threadId, body: "Resposta" }, {} as never);
    expect(matrix.sendText).toHaveBeenCalledWith(
      "u1-cn-link1",
      "!private:althius.local",
      "Resposta",
      expect.any(String),
    );
  });

  it("reacts to the remembered connector event only when enabled, including failed sends", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "" });
    const threadId = "whatsapp:connector:u1:!private%3Ahs";
    line.rememberConnectorEvent(threadId, "$in", true);
    await line.sendToThread({ threadId, body: "Resposta" }, {} as never);
    expect(matrix.sendReaction).toHaveBeenLastCalledWith(
      "u1",
      "!private:hs",
      "$in",
      "✅",
      expect.any(String),
    );

    const quietThread = "whatsapp:connector:u1:!quiet%3Ahs";
    line.rememberConnectorEvent(quietThread, "$quiet", false);
    await line.sendToThread({ threadId: quietThread, body: "Resposta" }, {} as never);
    expect(matrix.sendReaction).toHaveBeenCalledTimes(1);

    const failedThread = "whatsapp:connector:u1:!failed%3Ahs";
    line.rememberConnectorEvent(failedThread, "$failed", true);
    vi.mocked(matrix.sendText).mockRejectedValueOnce(new Error("send failed"));
    await expect(
      line.sendToThread({ threadId: failedThread, body: "Resposta" }, {} as never),
    ).rejects.toThrow("send failed");
    expect(matrix.sendReaction).toHaveBeenLastCalledWith(
      "u1",
      "!failed:hs",
      "$failed",
      "❌",
      expect.any(String),
    );
  });

  it("keeps connector outbound available without a global line only when requested", async () => {
    const matrix = client();
    const prisma = { senderAccount: { findFirst: vi.fn(async () => null) } } as never;
    await expect(whatsappLineSurfaces({ prisma, client: matrix })).resolves.toEqual([]);
    const surfaces = await whatsappLineSurfaces({
      prisma,
      client: matrix,
      connectorOutbound: true,
    });
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]?.platforms()).toEqual([expect.objectContaining({ provider: "whatsapp" })]);
  });

  it("opens a chat with a number through the bridge when the bot writes first", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const threadId = await line.openDirectThread("whatsapp", "5511988887777");
    expect(matrix.startChat).toHaveBeenCalledWith(
      MATRIX_LINE_USER,
      "whatsapp",
      "5511999990000",
      "5511988887777",
    );
    expect(threadId).toBe(`whatsapp:${encodeURIComponent("!new:althius.local")}`);
  });

  it("reads the person's address from the bridge's user for them", () => {
    expect(whatsappAddressOf("@whatsapp_5511988887777:althius.local")).toBe("5511988887777");
    expect(whatsappAddressOf("@whatsapp_lid-123:althius.local")).toBe("lid-123");
    expect(whatsappAddressOf("@telegram_1:althius.local")).toBeNull();
  });
});

describe("the line among the other platforms", () => {
  it("sends each conversation through the surface of its provider", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "5511999990000" });
    const combined = combineMessagingSurfaces([emptyMessagingSurface(), line]);
    expect(combined.platforms().map((platform) => platform.provider)).toEqual(["whatsapp"]);
    await combined.sendToThread(
      { threadId: `whatsapp:${encodeURIComponent("!line:althius.local")}`, body: "oi" },
      {} as never,
    );
    expect(matrix.sendText).toHaveBeenCalledTimes(1);
    await expect(
      combined.sendToThread({ threadId: "telegram:1", body: "oi" }, {} as never),
    ).rejects.toThrow();
  });

  it("routes connector threads to the Matrix surface for their provider", async () => {
    const matrix = client();
    const line = new MatrixLineSurface({ client: matrix, loginId: "" });
    const combined = combineMessagingSurfaces([emptyMessagingSurface(), line]);
    await combined.sendToThread(
      { threadId: "whatsapp:connector:u1:!private%3Ahs", body: "oi" },
      {} as never,
    );
    expect(matrix.sendText).toHaveBeenCalledWith("u1", "!private:hs", "oi", expect.any(String));
  });
});

describe("the Matrix server's events and the line", () => {
  const transaction = (
    events: unknown[],
    line: Parameters<typeof handleMatrixTransaction>[0]["line"],
    recordReply = vi.fn(async () => "unknown_room"),
  ) =>
    handleMatrixTransaction({
      authorization: "Bearer hs",
      hsToken: "hs",
      ownPrefix: "@althius_",
      body: { events },
      db: { recordReply },
      line,
    });

  const message = {
    type: "m.room.message",
    event_id: "$1",
    room_id: "!line:althius.local",
    sender: "@whatsapp_5511988887777:althius.local",
    content: { msgtype: "m.text", body: "oi" },
  };

  it("gives the line a message of a room no chat of Althius is in", async () => {
    const line = { userMxid: LINE_MXID, receive: vi.fn(async () => undefined), invited: vi.fn() };
    expect((await transaction([message], line)).status).toBe(200);
    expect(line.receive).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "!line:althius.local", sender: message.sender }),
    );
  });

  it("keeps a reply to a sequence for the sequence", async () => {
    const line = { userMxid: LINE_MXID, receive: vi.fn(async () => undefined), invited: vi.fn() };
    await transaction(
      [message],
      line,
      vi.fn(async () => "recorded"),
    );
    expect(line.receive).not.toHaveBeenCalled();
  });

  it("accepts an invitation of the line's user to a new chat", async () => {
    const line = { userMxid: LINE_MXID, receive: vi.fn(), invited: vi.fn(async () => undefined) };
    await transaction(
      [
        {
          type: "m.room.member",
          room_id: "!fresh:althius.local",
          state_key: LINE_MXID,
          content: { membership: "invite" },
        },
      ],
      line,
    );
    expect(line.invited).toHaveBeenCalledWith("!fresh:althius.local");
  });
});
