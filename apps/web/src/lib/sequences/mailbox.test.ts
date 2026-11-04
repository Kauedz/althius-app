import type { Connection } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { connectMailbox, disconnectMailbox, type MailboxApi } from "./mailbox";

const row = (overrides: Partial<Connection>): Connection =>
  ({
    id: "c1",
    connectorId: "composio",
    provider: "gmail",
    status: "connected",
    ...overrides,
  }) as Connection;

function api(overrides: Partial<MailboxApi> = {}): MailboxApi {
  return {
    begin: vi.fn(async () => ({ connectionId: "c1", authorizationUrl: "https://auth.example/g" })),
    complete: vi.fn(async () => row({})),
    list: vi.fn(async () => []),
    revoke: vi.fn(async () => ({ ok: true })),
    openUrl: vi.fn(),
    ...overrides,
  };
}

describe("connectMailbox", () => {
  it("authorizes Gmail through Composio, never through Unipile", async () => {
    const mailbox = api();
    expect(await connectMailbox(mailbox, new AbortController().signal)).toBe("connected");
    expect(mailbox.begin).toHaveBeenCalledWith({
      connectorId: "composio",
      provider: "gmail",
      displayName: "Gmail",
    });
    expect(mailbox.openUrl).toHaveBeenCalledWith("https://auth.example/g");
  });

  it("does not open a window when Composio needs none", async () => {
    const mailbox = api({
      begin: vi.fn(async () => ({ connectionId: "c1", authorizationUrl: null })),
    });
    await connectMailbox(mailbox, new AbortController().signal);
    expect(mailbox.openUrl).not.toHaveBeenCalled();
  });

  it("stops quietly when the person gives up", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await connectMailbox(api(), controller.signal)).toBe("aborted");
  });
});

describe("disconnectMailbox", () => {
  it("revokes every Gmail of the person and nothing else", async () => {
    const mailbox = api({
      list: vi.fn(async () => [
        row({ id: "a" }),
        row({ id: "b", provider: "notion" }),
        row({ id: "c", connectorId: "mcp" }),
        row({ id: "d" }),
      ]),
    });
    await disconnectMailbox(mailbox);
    expect(mailbox.revoke).toHaveBeenCalledTimes(2);
    expect(mailbox.revoke).toHaveBeenCalledWith({ connectionId: "a" });
    expect(mailbox.revoke).toHaveBeenCalledWith({ connectionId: "d" });
  });
});
