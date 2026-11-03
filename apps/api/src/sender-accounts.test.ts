import { createRouterClient } from "@orpc/server";
import { UnipileRequestError } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function setup(
  options: {
    senderAccount?: Record<string, unknown>;
    configured?: boolean;
    admin?: boolean;
    saveError?: Error;
  } = {},
) {
  const configured = options.configured ?? true;
  const bridge = {
    createAuthLink: vi.fn(async () => ({ url: "https://hosted.test/connect" })),
    disconnectAccount: vi.fn(async () => "disconnected" as const),
    listAccounts: vi.fn(async () => ({ accounts: [], complete: true })),
  };
  const settings = {
    resolve: vi.fn(async () => (configured ? { bridge, webhookSecret: "whsec" } : undefined)),
    configured: vi.fn(async () => configured),
    save: vi.fn(async () => {
      if (options.saveError) throw options.saveError;
    }),
  };
  const senderAccount = {
    findFirst: vi.fn(async () => null),
    findMany: vi.fn(async () => []),
    create: vi.fn(async ({ data }: { data: unknown }) => data),
    update: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    ...options.senderAccount,
  };
  const prisma = {
    user: {
      findUnique: vi.fn(async () => ({
        email: "owner@example.test",
        emailVerified: options.admin ?? true,
      })),
    },
    senderAccount,
    targetSequence: { updateMany: vi.fn(async () => ({ count: 0 })) },
  };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: {
        webOrigin: "https://app.test",
        adminEmails: ["owner@example.test"],
      },
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
      unipile: settings,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, bridge, settings, senderAccount, prisma };
}

describe("connecting a sender account", () => {
  it("opens an attempt and returns Unipile's hosted link, back to the sequences page", async () => {
    const { client, bridge, senderAccount } = setup();
    const before = Date.now();
    expect(await client.senderAccounts.connect({ channel: "whatsapp" })).toEqual({
      url: "https://hosted.test/connect",
    });
    const request = (
      bridge.createAuthLink.mock.calls[0] as unknown as [Record<string, unknown>]
    )[0];
    expect(request).toMatchObject({
      providers: ["whatsapp"],
      redirectUrl: "https://app.test/app/sequencias",
    });
    expect(request.attemptId).toMatch(UUID);
    const expiresIn = (request.expiresAt as Date).getTime() - before;
    expect(expiresIn).toBeGreaterThan(55 * 60_000);
    expect(expiresIn).toBeLessThan(65 * 60_000);
    const created = senderAccount.create.mock.calls[0] as unknown as [
      { data: { attemptId: string; userId: string; spaceId: string; channel: string } },
    ];
    expect(created[0].data).toMatchObject({
      attemptId: request.attemptId,
      userId: "user-1",
      spaceId: "space-1",
      channel: "whatsapp",
    });
  });

  it("offers Google, Outlook and mail accounts for e-mail", async () => {
    const { client, bridge } = setup();
    await client.senderAccounts.connect({ channel: "email" });
    const request = (
      bridge.createAuthLink.mock.calls[0] as unknown as [Record<string, unknown>]
    )[0];
    expect(request.providers).toEqual(["google", "outlook", "imap"]);
  });

  it("reconnects the account the person already has", async () => {
    const { client, bridge } = setup({
      senderAccount: { findFirst: vi.fn(async () => ({ id: "sa-1", unipileAccountId: "uni-1" })) },
    });
    await client.senderAccounts.connect({ channel: "linkedin", reconnect: true });
    const request = (
      bridge.createAuthLink.mock.calls[0] as unknown as [Record<string, unknown>]
    )[0];
    expect(request).toMatchObject({ reconnectAccountId: "uni-1" });
    expect(request).not.toHaveProperty("providers");
  });

  it("refuses, and opens no attempt, when Unipile has no credentials yet", async () => {
    const { client, senderAccount } = setup({ configured: false });
    await expect(client.senderAccounts.connect({ channel: "whatsapp" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(senderAccount.create).not.toHaveBeenCalled();
  });
});

describe("the person's sender accounts", () => {
  it("lists only their own, in this space", async () => {
    const findMany = vi.fn(async () => [
      { channel: "email", status: "connected", connectedAt: new Date("2026-11-01T00:00:00.000Z") },
    ]);
    const { client } = setup({ senderAccount: { findMany } });
    expect(await client.senderAccounts.list()).toEqual([
      { channel: "email", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
    ]);
    const args = findMany.mock.calls[0] as unknown as [{ where: unknown }];
    expect(args[0].where).toEqual({ spaceId: "space-1", userId: "user-1" });
  });

  it("disconnects at Unipile first, then forgets the account", async () => {
    const findMany = vi.fn(async () => [{ unipileAccountId: "uni-1" }]);
    const { client, bridge, senderAccount } = setup({ senderAccount: { findMany } });
    expect(await client.senderAccounts.disconnect({ channel: "whatsapp" })).toEqual({ ok: true });
    expect(bridge.disconnectAccount).toHaveBeenCalledWith("uni-1");
    expect(senderAccount.deleteMany).toHaveBeenCalled();
  });

  it("keeps the account when Unipile could not remove it, so it can be tried again", async () => {
    const findMany = vi.fn(async () => [{ unipileAccountId: "uni-1" }]);
    const { client, bridge, senderAccount } = setup({ senderAccount: { findMany } });
    bridge.disconnectAccount.mockRejectedValueOnce(new UnipileRequestError(503));
    await expect(client.senderAccounts.disconnect({ channel: "whatsapp" })).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
    expect(senderAccount.deleteMany).not.toHaveBeenCalled();
  });

  it("only asks Unipile for the list when an attempt is waiting", async () => {
    const none = setup();
    await none.client.senderAccounts.refresh();
    expect(none.bridge.listAccounts).not.toHaveBeenCalled();
    const waiting = setup({
      senderAccount: {
        findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
          where.unipileAccountId === null
            ? [
                {
                  id: "sa-1",
                  spaceId: "space-1",
                  userId: "user-1",
                  channel: "whatsapp",
                  attemptId: "att-1",
                  createdAt: new Date(),
                },
              ]
            : [],
        ),
      },
    });
    await waiting.client.senderAccounts.refresh();
    expect(waiting.bridge.listAccounts).toHaveBeenCalledTimes(1);
  });
});

describe("the Unipile credentials", () => {
  it("tells an admin they can configure, and where Unipile should call", async () => {
    const { client } = setup({ configured: false });
    expect(await client.unipileSetup.get()).toEqual({
      canConfigure: true,
      configured: false,
      webhookUrl: "https://app.test/api/v1/unipile/webhook",
    });
    const other = setup({ admin: false });
    expect((await other.client.unipileSetup.get()).canConfigure).toBe(false);
  });

  it("lets only an admin save them", async () => {
    const admin = setup();
    expect(
      await admin.client.unipileSetup.save({ apiKey: "key-1", webhookSecret: "secret-1" }),
    ).toEqual({ ok: true });
    expect(admin.settings.save).toHaveBeenCalledWith(
      { apiKey: "key-1", webhookSecret: "secret-1" },
      expect.objectContaining({ spaceId: "space-1", userId: "user-1" }),
    );
    const other = setup({ admin: false });
    await expect(
      other.client.unipileSetup.save({ apiKey: "key-1", webhookSecret: "secret-1" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(other.settings.save).not.toHaveBeenCalled();
  });

  it("says they were not accepted without repeating them", async () => {
    const { client } = setup({ saveError: new Error("Could not verify these credentials") });
    const error = await client.unipileSetup
      .save({ apiKey: "key-1", webhookSecret: "secret-1" })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      message: "Could not verify these credentials",
    });
    expect(JSON.stringify(error)).not.toContain("key-1");
  });
});
