import type { Connection } from "@althius/contracts";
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

const signal = () => new AbortController().signal;

describe("connectMailbox", () => {
  it("authorizes Gmail through Composio, never through Unipile", async () => {
    const mailbox = api();
    expect(await connectMailbox(mailbox, signal(), 1)).toBe("connected");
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
    await connectMailbox(mailbox, signal(), 1);
    expect(mailbox.openUrl).not.toHaveBeenCalled();
  });

  it("notices a Gmail that got connected even when the attempt itself still reads pending", async () => {
    let looks = 0;
    const mailbox = api({
      complete: vi.fn(async () => row({ status: "pending" })),
      list: vi.fn(async () => {
        looks += 1;
        return looks < 3 ? [row({ status: "pending" })] : [row({ id: "other" })];
      }),
    });
    expect(await connectMailbox(mailbox, signal(), 1)).toBe("connected");
    expect(looks).toBe(3);
  });

  it("keeps looking when a look fails", async () => {
    let looks = 0;
    const mailbox = api({
      complete: vi.fn(async () => {
        throw new Error("network");
      }),
      list: vi.fn(async () => {
        looks += 1;
        if (looks === 1) throw new Error("network");
        return [row({})];
      }),
    });
    expect(await connectMailbox(mailbox, signal(), 1)).toBe("connected");
  });

  it("stops quietly when the person gives up", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(
      await connectMailbox(
        api({ complete: vi.fn(async () => row({ status: "pending" })) }),
        controller.signal,
        1,
      ),
    ).toBe("aborted");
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
