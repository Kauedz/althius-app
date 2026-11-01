import { describe, expect, it, vi } from "vitest";
import { createUnipileBridge } from "./bridge.js";
import { createUnipileClient } from "./client.js";
import { UnipileChatRequestError, UnipileUnreadableResponse } from "./errors.js";
import { readLinkedInProfile } from "./readers.js";

const BASE = "https://api.unipile.test";

function bridgeWith(body: unknown, status = 200) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  const bridge = createUnipileBridge(
    createUnipileClient({ baseUrl: BASE, apiKey: "k", fetch: fetchMock }),
  );
  const call = (index = 0) => {
    const [url, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[index] as [
      string,
      RequestInit,
    ];
    return {
      url,
      method: init.method,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
  };
  return { bridge, call };
}

describe("e-mail", () => {
  it("sends through the account's own route and returns the ids", async () => {
    const { bridge, call } = bridgeWith({ id: "e-1", message_id: "<m@x>" });
    const sent = await bridge.sendEmail("acc 1", {
      to: [{ email: "rita@acme.example", display_name: "Rita" }],
      subject: "Hello",
      plain_text: "Hi there",
    });
    expect(sent).toEqual({ id: "e-1", message_id: "<m@x>" });
    expect(call()).toMatchObject({
      url: `${BASE}/v2/acc%201/emails/send`,
      method: "POST",
      body: { subject: "Hello", plain_text: "Hi there" },
    });
  });

  it("is unreadable, so uncertain, when the answer has no id", async () => {
    const { bridge } = bridgeWith({ object: "EmailSent" });
    await expect(
      bridge.sendEmail("a", { to: [{ email: "a@b.co" }], subject: "s", plain_text: "t" }),
    ).rejects.toBeInstanceOf(UnipileUnreadableResponse);
  });
});

describe("chats", () => {
  it("opens a chat with the user id and the text, leaving out an empty attachment list", async () => {
    const { bridge, call } = bridgeWith({ chat_id: "c-1", message_id: "m-1" });
    const sent = await bridge.startChat("a-1", {
      userId: "5511999990000@s.whatsapp.net",
      text: "Hi",
      attachments: [],
    });
    expect(sent).toEqual({ chat_id: "c-1", message_id: "m-1" });
    expect(call()).toMatchObject({
      url: `${BASE}/v2/a-1/chats/send`,
      body: { users_ids: ["5511999990000@s.whatsapp.net"], text: "Hi" },
    });
    expect(call().body).not.toHaveProperty("attachments");
  });

  it("continues a chat and keeps its id when the answer only has a message id", async () => {
    const { bridge, call } = bridgeWith({ id: "m-9" });
    const sent = await bridge.sendChatMessage("a-1", "c-1", "Again");
    expect(sent).toEqual({ chat_id: "c-1", message_id: "m-9" });
    expect(call().url).toBe(`${BASE}/v2/a-1/chats/c-1/messages/send`);
  });

  it("takes the chat id from `id` when opening a chat and only that came", async () => {
    const { bridge } = bridgeWith({ id: "c-7" });
    expect(await bridge.startChat("a-1", { userId: "u", text: "Hi" })).toEqual({
      chat_id: "c-7",
      message_id: null,
    });
  });
});

describe("LinkedIn", () => {
  it("sends an invitation with the note, or without the field when the note is blank", async () => {
    const withNote = bridgeWith({ id: "i-1" });
    expect(await withNote.bridge.sendInvitation("a", { userId: "u-1", message: "Hello" })).toEqual({
      id: "i-1",
    });
    expect(withNote.call()).toMatchObject({
      url: `${BASE}/v2/a/users/me/relation-requests`,
      body: { user_id: "u-1", message: "Hello" },
    });
    const blank = bridgeWith({ invitation_id: "i-2" });
    await blank.bridge.sendInvitation("a", { userId: "u-1", message: "  " });
    expect(blank.call().body).toEqual({ user_id: "u-1" });
  });

  it("asks for a profile by its public identifier", async () => {
    const { bridge, call } = bridgeWith({ id: "p-1", network_distance: "FIRST_DEGREE" });
    expect(await bridge.getLinkedInProfile("a", "rita souza")).toEqual({
      providerId: "p-1",
      firstDegree: true,
    });
    expect(call().url).toBe(`${BASE}/v2/a/users/rita%20souza`);
  });
});

describe("readLinkedInProfile", () => {
  it.each([
    [{ id: "p", network_distance: "FIRST_DEGREE" }, true],
    [{ id: "p", distance: 1 }, true],
    [{ id: "p", connection_degree: "1st" }, true],
    [{ id: "p", is_connection: true }, true],
    [{ id: "p", network_distance: "SECOND_DEGREE" }, false],
    [{ id: "p", distance: 3 }, false],
    [{ id: "p", relation: "OUT_OF_NETWORK" }, false],
    [{ id: "p" }, null],
    [{ id: "p", distance: "who knows" }, null],
  ])("reads %j as first degree = %s", (profile, firstDegree) => {
    expect(readLinkedInProfile(profile).firstDegree).toBe(firstDegree);
  });

  it("takes the native id from id, provider_id or user_id, and refuses a profile without one", () => {
    expect(readLinkedInProfile({ provider_id: "a" }).providerId).toBe("a");
    expect(readLinkedInProfile({ user_id: 7 }).providerId).toBe("7");
    expect(() => readLinkedInProfile({ distance: 1 })).toThrow(UnipileUnreadableResponse);
  });
});

describe("accounts", () => {
  it("builds a link for a new connection and for a reconnection", async () => {
    const created = bridgeWith({ link: "https://hosted.test/a" });
    const expiresAt = new Date("2026-11-02T00:00:00.000Z");
    expect(
      await created.bridge.createAuthLink({
        providers: ["WHATSAPP"],
        expiresAt,
        redirectUrl: "https://app.example/back",
        attemptId: "attempt-1",
      }),
    ).toEqual({ url: "https://hosted.test/a" });
    expect(created.call()).toMatchObject({
      url: `${BASE}/v2/auth/link`,
      body: {
        providers: ["WHATSAPP"],
        state: "attempt-1",
        redirect_uri: "https://app.example/back",
        expires_on: expiresAt.toISOString(),
      },
    });
    const again = bridgeWith({ data: { link: "https://hosted.test/b" } });
    await again.bridge.createAuthLink({
      reconnectAccountId: "acc-9",
      expiresAt,
      redirectUrl: "https://app.example/back",
      attemptId: "attempt-2",
    });
    expect(again.call().body).toMatchObject({ account_id: "acc-9" });
    expect(again.call().body).not.toHaveProperty("providers");
  });

  it("treats an account Unipile no longer has as disconnected", async () => {
    const gone = bridgeWith({}, 404);
    expect(await gone.bridge.disconnectAccount("acc-1")).toBe("already_gone");
    const done = bridgeWith({ object: "AccountDeleted" });
    expect(await done.bridge.disconnectAccount("acc-1")).toBe("disconnected");
    expect(done.call()).toMatchObject({ url: `${BASE}/v2/accounts/acc-1`, method: "DELETE" });
    const broken = bridgeWith({}, 500);
    await expect(broken.bridge.disconnectAccount("acc-1")).rejects.toBeInstanceOf(
      UnipileChatRequestError,
    );
  });

  it("lists the accounts with a state, and says when the list is incomplete", async () => {
    const { bridge, call } = bridgeWith({
      data: [
        { id: "a", provider: "WHATSAPP", status: "running", created_at: "2026-11-01T00:00:00Z" },
        { id: "b", provider: "LINKEDIN", status: "errored" },
        { id: "c", provider: "GOOGLE" },
      ],
      has_more: true,
    });
    const listed = await bridge.listAccounts();
    expect(listed.accounts.map((account) => [account.id, account.state])).toEqual([
      ["a", "connected"],
      ["b", "attention"],
      ["c", "unknown"],
    ]);
    expect(listed.complete).toBe(false);
    expect(call().url).toBe(`${BASE}/v2/accounts/?limit=100`);
  });
});
