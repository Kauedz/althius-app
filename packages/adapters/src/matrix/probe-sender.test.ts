import { describe, expect, it, vi } from "vitest";
import { probeMatrixUser, sendProbeMessage } from "./probe-sender.js";

function client(logins: string[] = ["login-1"]) {
  return {
    ensureUser: vi.fn(async () => {}),
    logins: vi.fn(async () => logins),
    startChat: vi.fn(async () => ({ roomId: "!probe:althius.local" })),
    joinRoom: vi.fn(async () => {}),
    sendText: vi.fn(async () => {}),
  };
}

describe("sendProbeMessage", () => {
  it("sends from the person's probe user, never their sequence user, after remembering the chat", async () => {
    const matrix = client();
    const order: string[] = [];
    matrix.sendText.mockImplementation(async () => {
      order.push("send");
    });
    await sendProbeMessage({
      client: matrix as never,
      userId: "u1",
      phone: "(11) 98888-7777",
      text: "Oi! Vocês fazem entrega em Campinas?",
      remember: async () => {
        order.push("remember");
      },
    });
    expect(probeMatrixUser("u1")).toBe("u1-probe");
    expect(matrix.ensureUser).toHaveBeenCalledWith("u1-probe");
    expect(matrix.startChat).toHaveBeenCalledWith(
      "u1-probe",
      "whatsapp",
      "login-1",
      "+5511988887777",
    );
    expect(matrix.sendText).toHaveBeenCalledWith(
      "u1-probe",
      "!probe:althius.local",
      "Oi! Vocês fazem entrega em Campinas?",
      expect.any(String),
    );
    expect(order).toEqual(["remember", "send"]);
  });

  it("sends nothing without a connected probe WhatsApp", async () => {
    const matrix = client([]);
    await expect(
      sendProbeMessage({
        client: matrix as never,
        userId: "u1",
        phone: "11988887777",
        text: "Oi",
        remember: async () => {},
      }),
    ).rejects.toThrow("no_probe_account");
    expect(matrix.sendText).not.toHaveBeenCalled();
  });
});
