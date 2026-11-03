import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountMatrixAppservice } from "./matrix-appservice.js";

function setup() {
  const recordReply = vi.fn(async () => "recorded");
  const app = new Hono();
  mountMatrixAppservice(app, { hsToken: "hs-secret", ownPrefix: "@althius_", db: { recordReply } });
  const put = (path: string, body: string, token = "hs-secret") =>
    app.request(path, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body,
    });
  return { put, recordReply };
}

const batch = JSON.stringify({
  events: [
    {
      type: "m.room.message",
      event_id: "$e1",
      room_id: "!r:althius.local",
      sender: "@whatsapp_55119:althius.local",
      content: { msgtype: "m.text", body: "Oi" },
    },
  ],
});

describe("the Matrix appservice routes", () => {
  it("takes the events the server pushes, on the spec's path and on the older one", async () => {
    const { put, recordReply } = setup();
    expect((await put("/_matrix/app/v1/transactions/t1", batch)).status).toBe(200);
    expect((await put("/transactions/t2", batch)).status).toBe(200);
    expect(recordReply).toHaveBeenCalledTimes(2);
  });

  it("refuses a caller without the server's token", async () => {
    const { put, recordReply } = setup();
    expect((await put("/_matrix/app/v1/transactions/t1", batch, "wrong")).status).toBe(403);
    expect(recordReply).not.toHaveBeenCalled();
  });

  it("answers 400 to a body that is not JSON, once the token is right", async () => {
    const { put } = setup();
    expect((await put("/_matrix/app/v1/transactions/t1", "not json")).status).toBe(400);
  });
});
