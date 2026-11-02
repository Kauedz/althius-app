import { describe, expect, it, vi } from "vitest";
import { type SequenceMessage, SequenceSendRefused } from "../sequence-dispatch.js";
import type { UnipileBridge } from "./bridge.js";
import { UnipileChatRequestError, UnipileRequestError } from "./errors.js";
import { createUnipileSequenceSender } from "./sender.js";

function setup(
  overrides: Partial<UnipileBridge> = {},
  options: { account?: string | null; inviteNoteLimit?: number } = {},
) {
  const bridge = {
    sendEmail: vi.fn(async () => ({ id: "e-1", message_id: null })),
    startChat: vi.fn(async () => ({ chat_id: "c-1", message_id: "m-1" })),
    sendChatMessage: vi.fn(),
    sendInvitation: vi.fn(async () => ({ id: "i-1" })),
    getLinkedInProfile: vi.fn(async () => ({ providerId: "p-1", firstDegree: true })),
    ...overrides,
  } as unknown as UnipileBridge;
  const accountFor = vi.fn(async () => (options.account === undefined ? "acc-1" : options.account));
  const sender = createUnipileSequenceSender({
    bridge,
    accounts: { accountFor },
    ...(options.inviteNoteLimit ? { inviteNoteLimit: options.inviteNoteLimit } : {}),
  });
  return { bridge, accountFor, sender };
}

const message = (overrides: Partial<SequenceMessage> = {}): SequenceMessage => ({
  channel: "email",
  spaceId: "ws",
  senderUserId: "user-1",
  to: {
    name: "Rita Souza",
    email: "rita@acme.example",
    phone: "+55 (11) 99999-0000",
    linkedinUrl: "https://www.linkedin.com/in/rita-souza/",
  },
  subject: "Hello",
  body: "Hi there",
  ...overrides,
});

const refused = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe("e-mail", () => {
  it("sends from the account of whoever approved the sequence", async () => {
    const { sender, bridge, accountFor } = setup();
    await sender.send(message());
    expect(accountFor).toHaveBeenCalledWith("ws", "user-1", "email");
    expect(bridge.sendEmail).toHaveBeenCalledWith("acc-1", {
      to: [{ email: "rita@acme.example", display_name: "Rita Souza" }],
      subject: "Hello",
      plain_text: "Hi there",
    });
  });

  it("refuses for good, with nothing sent, when that person has no account", async () => {
    const { sender, bridge } = setup({}, { account: null });
    const error = await refused(sender.send(message()));
    expect(error).toBeInstanceOf(SequenceSendRefused);
    expect((error as SequenceSendRefused).reason).toBe("no_sender_account");
    expect(bridge.sendEmail).not.toHaveBeenCalled();
  });
});

describe("WhatsApp", () => {
  it("opens a chat with the number as a WhatsApp id", async () => {
    const { sender, bridge } = setup();
    await sender.send(message({ channel: "whatsapp" }));
    expect(bridge.startChat).toHaveBeenCalledWith("acc-1", {
      userId: "5511999990000@s.whatsapp.net",
      text: "Hi there",
    });
  });

  it("does not call Unipile for a number that cannot be one", async () => {
    const { sender, bridge } = setup();
    const error = await refused(
      sender.send(message({ channel: "whatsapp", to: { ...message().to, phone: "123" } })),
    );
    expect((error as SequenceSendRefused).reason).toBe("invalid_phone");
    expect(bridge.startChat).not.toHaveBeenCalled();
  });
});

describe("LinkedIn", () => {
  const linkedin = (overrides: Partial<SequenceMessage> = {}) =>
    message({ channel: "linkedin", subject: null, ...overrides });

  it("messages a connection", async () => {
    const { sender, bridge } = setup();
    await sender.send(linkedin());
    expect(bridge.getLinkedInProfile).toHaveBeenCalledWith("acc-1", "rita-souza");
    expect(bridge.startChat).toHaveBeenCalledWith("acc-1", { userId: "p-1", text: "Hi there" });
    expect(bridge.sendInvitation).not.toHaveBeenCalled();
  });

  it("invites someone who is not a connection, with the message as the note", async () => {
    const { sender, bridge } = setup({
      getLinkedInProfile: vi.fn(async () => ({ providerId: "p-2", firstDegree: false })),
    });
    await sender.send(linkedin());
    expect(bridge.sendInvitation).toHaveBeenCalledWith("acc-1", {
      userId: "p-2",
      message: "Hi there",
    });
    expect(bridge.startChat).not.toHaveBeenCalled();
  });

  it("never cuts a note that is too long", async () => {
    const { sender, bridge } = setup(
      { getLinkedInProfile: vi.fn(async () => ({ providerId: "p-2", firstDegree: false })) },
      { inviteNoteLimit: 10 },
    );
    const error = await refused(sender.send(linkedin({ body: "x".repeat(11) })));
    expect((error as SequenceSendRefused).reason).toBe("invite_note_too_long");
    expect(bridge.sendInvitation).not.toHaveBeenCalled();
  });

  it("does not guess when the relation is unknown", async () => {
    const { sender, bridge } = setup({
      getLinkedInProfile: vi.fn(async () => ({ providerId: "p-3", firstDegree: null })),
    });
    const error = await refused(sender.send(linkedin()));
    expect((error as SequenceSendRefused).reason).toBe("linkedin_relation_unknown");
    expect(bridge.startChat).not.toHaveBeenCalled();
    expect(bridge.sendInvitation).not.toHaveBeenCalled();
  });

  it("refuses a profile address it cannot read, before asking Unipile", async () => {
    const { sender, bridge } = setup();
    const error = await refused(
      sender.send(linkedin({ to: { ...message().to, linkedinUrl: "https://example.com/x" } })),
    );
    expect((error as SequenceSendRefused).reason).toBe("linkedin_profile_invalid");
    expect(bridge.getLinkedInProfile).not.toHaveBeenCalled();
  });

  it("refuses for good when the profile is not found, and safely when the lookup itself fails", async () => {
    const notFound = setup({
      getLinkedInProfile: vi.fn(async () => {
        throw new UnipileChatRequestError(404, null, "http_404");
      }),
    });
    expect(((await refused(notFound.sender.send(linkedin()))) as SequenceSendRefused).reason).toBe(
      "linkedin_profile_not_found",
    );
    const flaky = setup({
      getLinkedInProfile: vi.fn(async () => {
        throw new UnipileRequestError(503);
      }),
    });
    const error = await refused(flaky.sender.send(linkedin()));
    expect(error).toBeInstanceOf(SequenceSendRefused);
    expect((error as SequenceSendRefused).reason).toBe("profile_lookup_failed");
    expect(flaky.bridge.startChat).not.toHaveBeenCalled();
  });
});

describe("what Unipile says when it fails", () => {
  it("turns a definite refusal into the provider's reason and leaves an uncertain failure alone", async () => {
    const definite = setup({
      sendEmail: vi.fn(async () => {
        throw new UnipileChatRequestError(422, null, "recipient_not_found");
      }),
    });
    const refusal = await refused(definite.sender.send(message()));
    expect(refusal).toBeInstanceOf(SequenceSendRefused);
    expect((refusal as SequenceSendRefused).reason).toBe("recipient_not_found");

    const uncertainError = new UnipileRequestError(503);
    const uncertain = setup({
      sendEmail: vi.fn(async () => {
        throw uncertainError;
      }),
    });
    const thrown = await refused(uncertain.sender.send(message()));
    expect(thrown).toBe(uncertainError);
    expect(thrown).not.toBeInstanceOf(SequenceSendRefused);
  });
});
