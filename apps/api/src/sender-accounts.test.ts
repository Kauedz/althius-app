import { MatrixRequestError, UnipileRequestError } from "@althius/adapters";
import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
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
    matrix?: boolean;
    mailbox?: { createdAt: Date };
    channels?: string[];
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
  const matrixClient = {
    ensureUser: vi.fn(async () => {}),
    submitLogin: vi.fn(async () => ({ kind: "complete" as const, loginId: "L7" }) as unknown),
    startLogin: vi.fn(async () => ({
      kind: "qr" as const,
      loginId: "L1",
      stepId: "S1",
      data: "https://wa.me/qr#abc",
    })),
    waitLogin: vi.fn(async () => null as unknown),
    cancelLogin: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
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
    connection: { findFirst: vi.fn(async () => options.mailbox ?? null) },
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
      ...(options.matrix === false
        ? {}
        : { matrix: { client: matrixClient, channels: options.channels ?? ["whatsapp"] } }),
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, bridge, settings, senderAccount, prisma, matrixClient };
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

describe("connecting through a bridge", () => {
  it("lists the channels this deployment connects that way, and none without one", async () => {
    expect(await setup().client.senderAccounts.bridged()).toEqual(["whatsapp"]);
    expect(await setup({ matrix: false }).client.senderAccounts.bridged()).toEqual([]);
  });

  it("starts a login for the person and hands back the code to scan", async () => {
    const { client, matrixClient } = setup();
    expect(
      await client.senderAccounts.matrixStart({ channel: "whatsapp", acceptedRisk: true }),
    ).toEqual({ status: "qr", loginId: "L1", stepId: "S1", qr: "https://wa.me/qr#abc" });
    expect(matrixClient.ensureUser).toHaveBeenCalledWith("user-1");
    expect(matrixClient.startLogin).toHaveBeenCalledWith("user-1", "whatsapp", "qr");
  });

  it("does not start without the person's acceptance of the risk", async () => {
    const { client, matrixClient } = setup();
    await expect(
      client.senderAccounts.matrixStart({ channel: "whatsapp", acceptedRisk: false } as never),
    ).rejects.toBeDefined();
    expect(matrixClient.startLogin).not.toHaveBeenCalled();
  });

  it("refuses a channel the deployment has no bridge for", async () => {
    const { client } = setup();
    await expect(
      client.senderAccounts.matrixStart({ channel: "linkedin", acceptedRisk: true }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      setup({ matrix: false }).client.senderAccounts.matrixStart({
        channel: "whatsapp",
        acceptedRisk: true,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("says nothing changed yet when the wait runs out", async () => {
    const { client } = setup();
    expect(
      await client.senderAccounts.matrixWait({ channel: "whatsapp", loginId: "L1", stepId: "S1" }),
    ).toEqual({ status: "waiting" });
  });

  it("hands over a refreshed code", async () => {
    const { client, matrixClient } = setup();
    matrixClient.waitLogin.mockResolvedValueOnce({
      kind: "qr",
      loginId: "L1",
      stepId: "S2",
      data: "https://wa.me/qr#new",
    });
    expect(
      await client.senderAccounts.matrixWait({ channel: "whatsapp", loginId: "L1", stepId: "S1" }),
    ).toEqual({ status: "qr", loginId: "L1", stepId: "S2", qr: "https://wa.me/qr#new" });
  });

  it("saves the account, with the acceptance, when the login completes", async () => {
    const { client, matrixClient, senderAccount } = setup();
    matrixClient.waitLogin.mockResolvedValueOnce({ kind: "complete", loginId: "L9" });
    expect(
      await client.senderAccounts.matrixWait({ channel: "whatsapp", loginId: "L1", stepId: "S1" }),
    ).toEqual({ status: "connected" });
    const created = (
      senderAccount.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }]
    )[0].data;
    expect(created).toMatchObject({
      spaceId: "space-1",
      userId: "user-1",
      channel: "whatsapp",
      status: "connected",
      matrixLoginId: "L9",
    });
    expect(created.riskAcceptedAt).toBeInstanceOf(Date);
  });

  it("turns a refusal of the bridge into a message for the person", async () => {
    const { client, matrixClient } = setup();
    matrixClient.startLogin.mockRejectedValueOnce(new MatrixRequestError(400, "M_BAD", "no"));
    await expect(
      client.senderAccounts.matrixStart({ channel: "whatsapp", acceptedRisk: true }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    matrixClient.startLogin.mockRejectedValueOnce(new Error("The Matrix server answered 502."));
    await expect(
      client.senderAccounts.matrixStart({ channel: "whatsapp", acceptedRisk: true }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("logs the person out of the bridge before removing the account", async () => {
    const { client, matrixClient, senderAccount } = setup({
      senderAccount: {
        findMany: vi.fn(async () => [{ matrixLoginId: "L9", unipileAccountId: null }]),
      },
    });
    await client.senderAccounts.disconnect({ channel: "whatsapp" });
    expect(matrixClient.logout).toHaveBeenCalledWith("user-1", "whatsapp", "L9");
    expect(senderAccount.deleteMany).toHaveBeenCalled();
  });

  it("cancels a login that was never finished", async () => {
    const { client, matrixClient } = setup();
    await client.senderAccounts.matrixCancel({ channel: "whatsapp", loginId: "L1" });
    expect(matrixClient.cancelLogin).toHaveBeenCalledWith("user-1", "whatsapp", "L1");
  });
});

describe("a Gmail connected through Composio", () => {
  it("shows as the person's e-mail account", async () => {
    const { client } = setup({ mailbox: { createdAt: new Date("2026-11-02T00:00:00.000Z") } });
    expect(await client.senderAccounts.list()).toEqual([
      { channel: "email", status: "connected", connectedAt: "2026-11-02T00:00:00.000Z" },
    ]);
  });

  it("does not hide an e-mail account the person connected through Unipile", async () => {
    const { client } = setup({
      mailbox: { createdAt: new Date("2026-11-02T00:00:00.000Z") },
      senderAccount: {
        findMany: vi.fn(async () => [
          {
            channel: "email",
            status: "connected",
            connectedAt: new Date("2026-11-01T00:00:00.000Z"),
            updatedAt: new Date(),
            id: "sa-1",
          },
        ]),
      },
    });
    expect(await client.senderAccounts.list()).toEqual([
      { channel: "email", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
    ]);
  });

  it("does not let an old Unipile attempt hide the Gmail, or show as waiting for Unipile", async () => {
    const stale = {
      channel: "email",
      status: "pending",
      connectedAt: null,
      updatedAt: new Date(),
      id: "sa-1",
    };
    const withGmail = setup({
      mailbox: { createdAt: new Date("2026-11-02T00:00:00.000Z") },
      senderAccount: { findMany: vi.fn(async () => [stale]) },
    });
    expect(await withGmail.client.senderAccounts.list()).toEqual([
      { channel: "email", status: "connected", connectedAt: "2026-11-02T00:00:00.000Z" },
    ]);
    const without = setup({ senderAccount: { findMany: vi.fn(async () => [stale]) } });
    expect(await without.client.senderAccounts.list()).toEqual([]);
  });
});

describe("a login that asks for fields", () => {
  const inputStep = {
    kind: "input" as const,
    loginId: "L2",
    stepId: "S1",
    fields: [
      { id: "identifier", label: "Email or phone number", secret: false },
      { id: "password", label: "Password", secret: true },
    ],
  };

  it("starts LinkedIn with its own way of logging in and asks for the fields", async () => {
    const { client, matrixClient } = setup({ channels: ["whatsapp", "linkedin"] });
    matrixClient.startLogin.mockResolvedValueOnce(inputStep as never);
    expect(
      await client.senderAccounts.matrixStart({ channel: "linkedin", acceptedRisk: true }),
    ).toEqual({
      status: "input",
      loginId: "L2",
      stepId: "S1",
      fields: inputStep.fields,
    });
    expect(matrixClient.startLogin).toHaveBeenCalledWith("user-1", "linkedin", "password");
  });

  it("passes the answers on to the bridge and saves the account when the login completes", async () => {
    const { client, matrixClient, senderAccount } = setup({ channels: ["whatsapp", "linkedin"] });
    expect(
      await client.senderAccounts.matrixSubmit({
        channel: "linkedin",
        loginId: "L2",
        stepId: "S1",
        values: { identifier: "ana@acme.example", password: "pw" },
      }),
    ).toEqual({ status: "connected" });
    expect(matrixClient.submitLogin).toHaveBeenCalledWith("user-1", "linkedin", "L2", "S1", {
      identifier: "ana@acme.example",
      password: "pw",
    });
    const created = (
      senderAccount.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }]
    )[0].data;
    expect(created).toMatchObject({
      channel: "linkedin",
      matrixLoginId: "L7",
      status: "connected",
    });
    expect(JSON.stringify(created)).not.toContain("pw");
  });

  it("asks again when the bridge wants another answer, such as a code", async () => {
    const { client, matrixClient } = setup({ channels: ["whatsapp", "linkedin"] });
    matrixClient.submitLogin.mockResolvedValueOnce({
      kind: "input",
      loginId: "L2",
      stepId: "S2",
      fields: [{ id: "code", label: "Code", secret: true }],
    });
    expect(
      await client.senderAccounts.matrixSubmit({
        channel: "linkedin",
        loginId: "L2",
        stepId: "S1",
        values: { identifier: "a", password: "b" },
      }),
    ).toMatchObject({ status: "input", stepId: "S2" });
  });

  it("never puts what the person typed in an error", async () => {
    const { client, matrixClient } = setup({ channels: ["whatsapp", "linkedin"] });
    matrixClient.submitLogin.mockRejectedValueOnce(
      new MatrixRequestError(400, "M_BAD", "password hunter2 wrong"),
    );
    const failure = await client.senderAccounts
      .matrixSubmit({
        channel: "linkedin",
        loginId: "L2",
        stepId: "S1",
        values: { password: "hunter2" },
      })
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "BAD_REQUEST" });
    expect(String((failure as Error).message)).not.toContain("hunter2");
  });
});
