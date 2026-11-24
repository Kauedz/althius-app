import { MatrixRequestError } from "@althius/adapters";
import type { Actor } from "@althius/contracts";
import { WHATSAPP_LINE_IS_PERSONAL } from "@althius/contracts";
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

function setup(
  options: {
    senderAccount?: Record<string, unknown>;
    admin?: boolean;
    matrix?: boolean;
    mailbox?: { createdAt: Date };
    channels?: string[];
  } = {},
) {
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
      ...(options.matrix === false
        ? {}
        : { matrix: { client: matrixClient, channels: options.channels ?? ["whatsapp"] } }),
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, senderAccount, prisma, matrixClient };
}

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
    expect(args[0].where).toEqual({ spaceId: "space-1", userId: "user-1", purpose: "sequence" });
  });

  it("forgets the account on disconnect", async () => {
    const findMany = vi.fn(async () => [{ matrixLoginId: null }]);
    const { client, senderAccount } = setup({ senderAccount: { findMany } });
    expect(await client.senderAccounts.disconnect({ channel: "whatsapp" })).toEqual({ ok: true });
    expect(senderAccount.deleteMany).toHaveBeenCalled();
  });

  it("refresh just returns the current list", async () => {
    const findMany = vi.fn(async () => [
      {
        channel: "whatsapp",
        status: "connected",
        connectedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ]);
    const { client } = setup({ senderAccount: { findMany } });
    expect(await client.senderAccounts.refresh()).toEqual([
      { channel: "whatsapp", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
    ]);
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

  it("connects the bots' WhatsApp line for an admin, as a login of its own", async () => {
    const { client, matrixClient, senderAccount } = setup();
    matrixClient.waitLogin.mockResolvedValueOnce({ kind: "complete", loginId: "5511900000000" });
    expect(
      await client.senderAccounts.matrixWait({
        channel: "whatsapp",
        loginId: "L1",
        stepId: "S1",
        purpose: "bot_line",
      }),
    ).toEqual({ status: "connected" });
    expect(matrixClient.waitLogin).toHaveBeenCalledWith(
      "whatsapp-line",
      "whatsapp",
      "L1",
      "S1",
      20_000,
    );
    expect(senderAccount.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ purpose: "bot_line", matrixLoginId: "5511900000000" }),
    });
  });

  it("refuses someone's own WhatsApp as the bots' line, and logs the line out of it", async () => {
    const { client, matrixClient, senderAccount } = setup({
      senderAccount: { findFirst: vi.fn(async () => ({ id: "own" })) },
    });
    matrixClient.waitLogin.mockResolvedValueOnce({ kind: "complete", loginId: "5511900000000" });
    await expect(
      client.senderAccounts.matrixWait({
        channel: "whatsapp",
        loginId: "L1",
        stepId: "S1",
        purpose: "bot_line",
      }),
    ).rejects.toMatchObject({ code: WHATSAPP_LINE_IS_PERSONAL });
    expect(matrixClient.logout).toHaveBeenCalledWith("whatsapp-line", "whatsapp", "5511900000000");
    expect(senderAccount.create).not.toHaveBeenCalled();
  });

  it("lets only an admin connect the bots' line", async () => {
    const { client } = setup({ admin: false });
    await expect(
      client.senderAccounts.matrixStart({
        channel: "whatsapp",
        acceptedRisk: true,
        purpose: "bot_line",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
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
        findMany: vi.fn(async () => [{ matrixLoginId: "L9" }]),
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

  it("keeps a connected e-mail sender-account row over the Composio mailbox", async () => {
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

  it("does not let an unfinished legacy e-mail attempt hide the Gmail", async () => {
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

  it("validates whatsapp numbers against the active bridge login", async () => {
    const findFirst = vi.fn(async () => ({ matrixLoginId: "L7" }));
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, matrixClient } = setup({
      senderAccount: { findFirst, updateMany },
      channels: ["whatsapp"],
    });
    (matrixClient as Record<string, unknown>).logins = vi.fn(async () => ["L7"]);
    (matrixClient as Record<string, unknown>).resolveIdentifier = vi.fn(async () => true);

    expect(await client.senderAccounts.validateWhatsapp({ phone: "(11) 99999-8888" })).toEqual({
      status: "valid",
      identifier: "+5511999998888",
    });
    expect(await client.senderAccounts.validateWhatsapp({ phone: "123" })).toEqual({
      status: "invalid",
      identifier: null,
    });
  });

  it("marks bridge sessions with zero live logins as attention on list", async () => {
    const findMany = vi.fn(async () => [
      {
        channel: "whatsapp",
        status: "connected",
        connectedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ]);
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const { client, matrixClient } = setup({
      senderAccount: { findMany, updateMany },
      channels: ["whatsapp"],
    });
    (matrixClient as Record<string, unknown>).logins = vi.fn(async () => []);

    expect(await client.senderAccounts.list()).toEqual([
      {
        channel: "whatsapp",
        status: "attention",
        connectedAt: "2026-11-01T00:00:00.000Z",
      },
    ]);
    expect(updateMany).toHaveBeenCalled();
  });
});
