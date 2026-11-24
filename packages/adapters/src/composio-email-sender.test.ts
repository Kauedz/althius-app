import type { ConnectorCall, ConnectorEvent } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { createComposioEmailSender } from "./composio-email-sender.js";
import type { SequenceMessage } from "./sequence-dispatch.js";
import { SequenceSendRefused } from "./sequence-dispatch.js";

const message = (overrides: Partial<SequenceMessage> = {}): SequenceMessage => ({
  channel: "email",
  spaceId: "ws",
  senderUserId: "u1",
  to: { name: "Rita", email: "rita@acme.example", phone: null, linkedinUrl: null },
  subject: "Hello",
  body: "Hi Rita",
  ...overrides,
});

const connection = {
  id: "conn-1",
  provider: "gmail",
  displayName: "Gmail",
  providerRef: "ca_123",
};

function setup(
  events: ConnectorEvent[],
  options: { connected?: boolean; composio?: boolean; throwing?: Error } = {},
) {
  const execute = vi.fn(async function* (_call: ConnectorCall, _context: unknown) {
    if (options.throwing) throw options.throwing;
    yield* events;
  });
  const sender = createComposioEmailSender({
    resolve: async () => (options.composio === false ? undefined : { execute }),
    connections: {
      forUser: vi.fn(async () => (options.connected === false ? null : connection)),
    },
  });
  return { sender, execute };
}

describe("createComposioEmailSender", () => {
  it("sends from the person's connected Gmail", async () => {
    const { sender, execute } = setup([{ type: "result", data: {} }]);
    await sender.send(message());
    const [call, context] = execute.mock.calls[0] as unknown as [
      ConnectorCall,
      Record<string, unknown>,
    ];
    expect(call.tool).toBe("GMAIL_SEND_EMAIL");
    expect(call.args).toEqual({
      recipient_email: "rita@acme.example",
      subject: "Hello",
      body: "Hi Rita",
      is_html: false,
    });
    expect(context).toMatchObject({
      spaceId: "ws",
      userId: "u1",
      connectedConnections: [
        { id: "conn-1", connectorId: "composio", externalId: "gmail", providerRef: "ca_123" },
      ],
    });
  });

  it("sends from the person's connected Outlook with Outlook's own call", async () => {
    const execute = vi.fn(async function* (_call: ConnectorCall, _context: unknown) {
      yield { type: "result", data: {} } as ConnectorEvent;
    });
    const sender = createComposioEmailSender({
      resolve: async () => ({ execute }),
      connections: {
        forUser: vi.fn(async () => ({
          ...connection,
          provider: "outlook",
          displayName: "Outlook",
        })),
      },
    });
    await sender.send(message());
    const [call, context] = execute.mock.calls[0] as unknown as [
      ConnectorCall,
      Record<string, unknown>,
    ];
    expect(call.tool).toBe("OUTLOOK_SEND_EMAIL");
    expect(call.args).toEqual({
      to: "rita@acme.example",
      subject: "Hello",
      body: "Hi Rita",
      is_html: false,
    });
    expect(context).toMatchObject({ connectedProviders: ["outlook"] });
  });

  it("refuses for good when the person has no mailbox connected, or Composio is off", async () => {
    const none = setup([], { connected: false });
    await expect(none.sender.send(message())).rejects.toMatchObject({
      reason: "no_sender_account",
    });
    expect(none.execute).not.toHaveBeenCalled();
    const off = setup([], { composio: false });
    await expect(off.sender.send(message())).rejects.toMatchObject({ reason: "composio_off" });
  });

  it("leaves a channel that is not e-mail, or a contact without an address, alone", async () => {
    const { sender, execute } = setup([{ type: "result", data: {} }]);
    await expect(sender.send(message({ channel: "whatsapp" }))).rejects.toMatchObject({
      reason: "channel_not_mail",
    });
    await expect(
      sender.send(message({ to: { ...message().to, email: null } })),
    ).rejects.toMatchObject({ reason: "invalid_email" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("refuses for good when the account has to be connected again", async () => {
    const { sender } = setup([
      {
        type: "error",
        message: "The gmail connection is no longer active. Ask the user to reconnect gmail.",
      },
    ]);
    await expect(sender.send(message())).rejects.toMatchObject({ reason: "connection_expired" });
  });

  it("keeps the outcome unknown when the call fails in any other way", async () => {
    for (const events of [
      [{ type: "error" as const, message: "timeout" }],
      [] as ConnectorEvent[],
    ]) {
      const failure = await setup(events)
        .sender.send(message())
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(SequenceSendRefused);
    }
    const thrown = await setup([], { throwing: new Error("network") })
      .sender.send(message())
      .catch((error: unknown) => error);
    expect(thrown).not.toBeInstanceOf(SequenceSendRefused);
  });
});
