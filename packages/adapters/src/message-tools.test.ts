import { describe, expect, it, vi } from "vitest";
import { messageSend } from "./message-tools.js";
import type { SequenceMessage } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

function setup(
  options: { send?: (message: SequenceMessage) => Promise<void>; contact?: unknown } = {},
) {
  const send = vi.fn(options.send ?? (async () => {}));
  const interactionCreate = vi.fn(async ({ data }: { data: unknown }) => data);
  const prisma = {
    targetContact: {
      findFirst: vi.fn(async () =>
        "contact" in options ? options.contact : { id: "c-1", name: "Ana", accountId: "acc-1" },
      ),
    },
    targetAccount: { findFirst: vi.fn(async () => ({ id: "acc-1", archivedAt: null })) },
    targetInteraction: { create: interactionCreate },
    targetSequence: { updateMany: vi.fn(async () => ({ count: 0 })) },
  } as never;
  const onAccountChange = vi.fn(async () => {});
  const deps = { prisma, outbound: { send }, onAccountChange } as never;
  return { deps, send, interactionCreate, onAccountChange };
}

const input = (args: Record<string, unknown>) => ({
  spaceId: "ws",
  userId: "u1",
  botId: "bot-1",
  args,
});

describe("messageSend", () => {
  it("sends one WhatsApp message from the person's account to the address given", async () => {
    const { deps, send } = setup();
    const result = await messageSend(
      deps,
      input({ channel: "whatsapp", to: "+5511900000001", body: "Oi, teste!" }),
    );
    expect(result).toEqual({ ok: true, channel: "whatsapp", to: "+5511900000001" });
    expect(send).toHaveBeenCalledWith({
      channel: "whatsapp",
      spaceId: "ws",
      senderUserId: "u1",
      to: { name: "+5511900000001", email: null, phone: "+5511900000001", linkedinUrl: null },
      subject: null,
      body: "Oi, teste!",
    });
  });

  it("puts an e-mail address in the e-mail field, with its subject", async () => {
    const { deps, send } = setup();
    await messageSend(
      deps,
      input({ channel: "email", to: "ana@acme.example", subject: "Oi", body: "Texto" }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "email",
        to: expect.objectContaining({ email: "ana@acme.example", phone: null }),
        subject: "Oi",
      }),
    );
  });

  it("sends a LinkedIn connection request with or without a note", async () => {
    const { deps, send } = setup();
    const plain = await messageSend(
      deps,
      input({
        channel: "linkedin",
        linkedinKind: "connection",
        to: "https://www.linkedin.com/in/ghadeer-ismael/",
      }),
    );
    expect(plain).toEqual({
      ok: true,
      channel: "linkedin",
      linkedinKind: "connection",
      to: "https://www.linkedin.com/in/ghadeer-ismael/",
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "linkedin",
        linkedinKind: "connection",
        body: "",
        to: expect.objectContaining({
          linkedinUrl: "https://www.linkedin.com/in/ghadeer-ismael/",
        }),
      }),
    );

    const noted = await messageSend(
      deps,
      input({
        channel: "linkedin",
        linkedinKind: "connection_note",
        to: "https://www.linkedin.com/in/ghadeer-ismael/",
        body: "Oi Ghadeer!",
      }),
    );
    expect(noted).toEqual({
      ok: true,
      channel: "linkedin",
      linkedinKind: "connection_note",
      to: "https://www.linkedin.com/in/ghadeer-ismael/",
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "linkedin",
        linkedinKind: "connection_note",
        body: "Oi Ghadeer!",
      }),
    );
  });

  it("needs a subject for e-mail, a body and a known channel", async () => {
    const { deps, send } = setup();
    for (const args of [
      { channel: "email", to: "ana@acme.example", body: "x" },
      { channel: "whatsapp", to: "+5511900000001", body: "  " },
      { channel: "sms", to: "+5511900000001", body: "x" },
      { channel: "whatsapp", body: "x" },
    ]) {
      expect(await messageSend(deps, input(args))).toHaveProperty("error");
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("writes it on the contact's account and lets a reply be found for them", async () => {
    const { deps, send, interactionCreate, onAccountChange } = setup();
    await messageSend(
      deps,
      input({ channel: "whatsapp", to: "+5511900000002", body: "Oi", contactId: "c-1" }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acc-1", contactId: "c-1" }),
    );
    expect(interactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        spaceId: "ws",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "message_sent",
        channel: expect.any(String),
        // Where it really went, even before the contact lists that number.
        address: "+5511900000002",
        origin: "bot",
        createdByBotId: "bot-1",
        createdByUserId: "u1",
      }),
    });
    expect(onAccountChange).toHaveBeenCalledWith("ws");
  });

  it("leaves a contact that is not in the space alone", async () => {
    const { deps, send } = setup({ contact: null });
    const result = await messageSend(
      deps,
      input({ channel: "whatsapp", to: "+5511900000002", body: "Oi", contactId: "nope" }),
    );
    expect(result).toEqual({ error: "Contact not found." });
    expect(send).not.toHaveBeenCalled();
  });

  it("says why nothing went out when the sender refused for good", async () => {
    const { deps: depsNoAccount } = setup({
      send: async () => {
        throw new SequenceSendRefused("no_sender_account");
      },
    });
    expect(
      await messageSend(
        depsNoAccount,
        input({ channel: "whatsapp", to: "+5511900000001", body: "Oi" }),
      ),
    ).toEqual({
      error:
        "Not sent: no_sender_account. Connect the account for this channel on the Sequences page.",
    });

    const { deps: depsDetail } = setup({
      send: async () => {
        throw new SequenceSendRefused("M_UNKNOWN", "LinkedIn rejected the request");
      },
    });
    expect(
      await messageSend(
        depsDetail,
        input({ channel: "linkedin", to: "https://www.linkedin.com/in/someone", body: "Oi" }),
      ),
    ).toEqual({
      error: "Not sent: LinkedIn rejected the request.",
    });
  });

  it("tells the bot not to retry when the outcome is unknown", async () => {
    const { deps, interactionCreate } = setup({
      send: async () => {
        throw new Error("The Matrix server answered 502.");
      },
    });
    const result = await messageSend(
      deps,
      input({ channel: "whatsapp", to: "+5511900000001", body: "Oi" }),
    );
    expect(result).toMatchObject({ uncertain: true });
    expect(JSON.stringify(result)).toContain("may have gone out");
    expect(interactionCreate).not.toHaveBeenCalled();
  });

  it("says so when this deployment cannot send at all", async () => {
    const result = await messageSend(
      { prisma: {} as never } as never,
      input({ channel: "whatsapp", to: "+5511900000001", body: "Oi" }),
    );
    expect(result).toEqual({ error: "Sending messages is not set up." });
  });
});
