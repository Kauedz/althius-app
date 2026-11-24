import { describe, expect, it, vi } from "vitest";
import type { SequenceMessage } from "../sequence-dispatch.js";
import { SequenceSendRefused } from "../sequence-dispatch.js";
import type { MatrixClient } from "./client.js";
import { MatrixRequestError } from "./client.js";
import { createMatrixSequenceSender, linkedinIdentifier, whatsappIdentifier } from "./sender.js";

function fakeClient(overrides: Partial<MatrixClient> = {}) {
  const base = {
    userMxid: (id: string) => `@althius_${id}:althius.local`,
    ensureUser: vi.fn(async (_userId: string) => {}),
    logins: vi.fn(async (..._args: string[]) => ["login-1"]),
    startChat: vi.fn(async (..._args: string[]) => ({ roomId: "!room:althius.local" })),
    joinRoom: vi.fn(async (_userId: string, _roomId: string) => {}),
    sendText: vi.fn(async (_userId: string, _roomId: string, _text: string, _txn: string) => {}),
    sendConnectionRequest: vi.fn(
      async (_userId: string, _loginId: string, _identifier: string, _note?: string) => {},
    ),
  };
  return Object.assign(base, overrides) as typeof base & MatrixClient;
}

const message = (overrides: Partial<SequenceMessage> = {}): SequenceMessage => ({
  channel: "whatsapp",
  spaceId: "space-1",
  senderUserId: "u1",
  to: {
    name: "Ana",
    email: null,
    phone: "(11) 99999-8888",
    linkedinUrl: "https://www.linkedin.com/in/ana",
  },
  subject: null,
  body: "Hi Ana!\n\nSaw your launch.\n\nGot a minute?",
  ...overrides,
});

function setup(client = fakeClient(), loginId: string | null = "login-1") {
  const pause = vi.fn(async () => {});
  const sender = createMatrixSequenceSender({
    client,
    logins: { loginFor: vi.fn(async () => loginId) },
    pause,
  });
  return { sender, client, pause };
}

describe("createMatrixSequenceSender", () => {
  it("opens the chat and sends each WhatsApp block as its own message, in order", async () => {
    const { sender, client, pause } = setup();
    await sender.send(message());
    expect(client.ensureUser).toHaveBeenCalledWith("u1");
    expect(client.startChat).toHaveBeenCalledWith("u1", "whatsapp", "login-1", "+5511999998888");
    expect(client.joinRoom).toHaveBeenCalledWith("u1", "!room:althius.local");
    expect(client.sendText.mock.calls.map((call) => call[2])).toEqual([
      "Hi Ana!",
      "Saw your launch.",
      "Got a minute?",
    ]);
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("sends a LinkedIn message as one text to the profile", async () => {
    const { sender, client } = setup();
    await sender.send(message({ channel: "linkedin", body: "Hi Ana,\n\nGot a minute?" }));
    expect(client.startChat).toHaveBeenCalledWith("u1", "linkedin", "login-1", "ana");
    expect(client.sendText).toHaveBeenCalledTimes(1);
    expect(client.sendText.mock.calls[0]?.[2]).toBe("Hi Ana,\n\nGot a minute?");
  });

  it("sends a LinkedIn connection request with or without a note", async () => {
    const { sender, client } = setup();
    await sender.send(
      message({
        channel: "linkedin",
        linkedinKind: "connection",
        body: "",
        to: { ...message().to, linkedinUrl: "https://www.linkedin.com/in/ghadeer-ismael/" },
      }),
    );
    expect(client.sendConnectionRequest).toHaveBeenCalledWith(
      "u1",
      "login-1",
      "ghadeer-ismael",
      undefined,
    );
    expect(client.startChat).not.toHaveBeenCalled();

    await sender.send(
      message({
        channel: "linkedin",
        linkedinKind: "connection_note",
        body: "Oi Ghadeer!",
        to: { ...message().to, linkedinUrl: "https://www.linkedin.com/in/ghadeer-ismael/" },
      }),
    );
    expect(client.sendConnectionRequest).toHaveBeenCalledWith(
      "u1",
      "login-1",
      "ghadeer-ismael",
      "Oi Ghadeer!",
    );
  });

  it("refuses for good when the person has no account connected for the channel", async () => {
    const { sender, client } = setup(fakeClient(), null);
    await expect(sender.send(message())).rejects.toThrow(SequenceSendRefused);
    expect(client.startChat).not.toHaveBeenCalled();
  });

  it("leaves e-mail to someone else", async () => {
    const { sender } = setup();
    await expect(sender.send(message({ channel: "email" }))).rejects.toMatchObject({
      reason: "channel_not_bridged",
    });
  });

  it("refuses a phone or a profile that cannot be addressed", async () => {
    const { sender } = setup();
    await expect(
      sender.send(message({ to: { ...message().to, phone: "12" } })),
    ).rejects.toMatchObject({ reason: "invalid_phone" });
    await expect(
      sender.send(
        message({ channel: "linkedin", to: { ...message().to, linkedinUrl: "https://x.example" } }),
      ),
    ).rejects.toMatchObject({ reason: "linkedin_profile_invalid" });
  });

  it("refuses for good when the bridge refuses before anything went out", async () => {
    const client = fakeClient({
      startChat: vi.fn(async () => {
        throw new MatrixRequestError(404, "M_NOT_FOUND", "no such user");
      }),
    });
    const { sender } = setup(client);
    await expect(sender.send(message())).rejects.toMatchObject({
      reason: "M_NOT_FOUND",
      detail: "no such user",
    });
  });

  it("keeps the outcome unknown when a block fails after another went out", async () => {
    const sendText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new MatrixRequestError(403, "M_FORBIDDEN", "no"));
    const { sender } = setup(fakeClient({ sendText }));
    const failure = await sender.send(message()).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MatrixRequestError);
    expect(failure).not.toBeInstanceOf(SequenceSendRefused);
  });

  it("does not treat a server error as a refusal", async () => {
    const client = fakeClient({
      startChat: vi.fn(async () => {
        throw new Error("The Matrix server answered 502.");
      }),
    });
    const { sender } = setup(client);
    const failure = await sender.send(message()).catch((error: unknown) => error);
    expect(failure).not.toBeInstanceOf(SequenceSendRefused);
  });
});

describe("which login sends", () => {
  it("sends from the login the bridge knows when the saved one is not among them", async () => {
    const client = fakeClient({ logins: vi.fn(async () => ["5511900000001"]) });
    const sender = createMatrixSequenceSender({
      client,
      logins: { loginFor: vi.fn(async () => "a-login-in-progress-id") },
      pause: vi.fn(async () => {}),
    });
    await sender.send(message({ body: "Hi" }));
    expect(client.startChat).toHaveBeenCalledWith(
      "u1",
      "whatsapp",
      "5511900000001",
      "+5511999998888",
    );
  });

  it("refuses for good when the bridge has no login for the person any more", async () => {
    const client = fakeClient({ logins: vi.fn(async () => []) });
    const sender = createMatrixSequenceSender({
      client,
      logins: { loginFor: vi.fn(async () => "login-1") },
    });
    await expect(sender.send(message())).rejects.toMatchObject({ reason: "no_sender_account" });
    expect(client.startChat).not.toHaveBeenCalled();
  });

  it("asks to connect again when the bridge lists a login the network signed out", async () => {
    const client = fakeClient({
      startChat: vi.fn(async () => {
        throw new MatrixRequestError(403, "M_FORBIDDEN", "Not logged in to LinkedIn");
      }),
    });
    const sender = createMatrixSequenceSender({
      client,
      logins: { loginFor: vi.fn(async () => "login-1") },
    });
    await expect(sender.send(message())).rejects.toMatchObject({ reason: "no_sender_account" });
  });
});

describe("remembering the chat", () => {
  const forContact = { accountId: "acc-1", contactId: "c-1" };

  it("saves the chat before anything goes out, so a reply is found for the contact", async () => {
    const remember = vi.fn(async () => {});
    const client = fakeClient();
    const sender = createMatrixSequenceSender({
      client,
      logins: { loginFor: vi.fn(async () => "login-1") },
      chats: { remember },
      pause: vi.fn(async () => {}),
    });
    await sender.send(message({ body: "Hi", ...forContact }));
    expect(remember).toHaveBeenCalledWith({
      spaceId: "space-1",
      userId: "u1",
      accountId: "acc-1",
      contactId: "c-1",
      roomId: "!room:althius.local",
      channel: "whatsapp",
      address: message().to.phone,
    });
    expect(remember.mock.invocationCallOrder[0]).toBeLessThan(
      client.sendText.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("sends nothing, and refuses for good, when the chat cannot be saved", async () => {
    const client = fakeClient();
    const sender = createMatrixSequenceSender({
      client,
      logins: { loginFor: vi.fn(async () => "login-1") },
      chats: {
        remember: vi.fn(async () => {
          throw new Error("database down");
        }),
      },
    });
    await expect(sender.send(message({ ...forContact }))).rejects.toMatchObject({
      reason: "chat_not_saved",
    });
    expect(client.sendText).not.toHaveBeenCalled();
  });

  it("checks whatsapp reachability via resolveIdentifier and refuses before startChat when unavailable", async () => {
    const client = {
      ...fakeClient(),
      resolveIdentifier: vi.fn(async () => false),
    };
    const sender = createMatrixSequenceSender({
      client: client as never,
      logins: { loginFor: vi.fn(async () => "login-1") },
    });
    await expect(sender.send(message({ ...forContact }))).rejects.toMatchObject({
      reason: "whatsapp_unavailable",
    });
    expect(client.resolveIdentifier).toHaveBeenCalledWith(
      "u1",
      "whatsapp",
      "login-1",
      "+5511999998888",
    );
    expect(client.startChat).not.toHaveBeenCalled();
  });
});

describe("identifiers", () => {
  it("puts a plus and a country code on a WhatsApp number", () => {
    expect(whatsappIdentifier("(11) 99999-8888")).toBe("+5511999998888");
    expect(whatsappIdentifier("+351 912 345 678")).toBe("+351912345678");
    expect(whatsappIdentifier("123")).toBeNull();
  });

  it("takes the profile name from a LinkedIn address", () => {
    expect(linkedinIdentifier("https://www.linkedin.com/in/ana-souza/")).toBe("ana-souza");
    expect(linkedinIdentifier("https://br.linkedin.com/in/ana-souza?trk=public_profile")).toBe(
      "ana-souza",
    );
    expect(linkedinIdentifier("https://example.com/in/ana")).toBeNull();
  });
});
