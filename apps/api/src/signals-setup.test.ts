import type { Actor } from "@althius/contracts";
import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import { spendPlatformCredits } from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof import("@althius/db")>()),
  spendPlatformCredits: vi.fn(async () => ({ ok: true, entryId: "entry-1" })),
  refundPlatformCredits: vi.fn(async () => {}),
}));

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

const proposed = {
  id: "pr-1",
  status: "proposed",
  accountId: "acc-1",
  toPhone: "5511988887777",
};

beforeEach(() => {
  vi.mocked(spendPlatformCredits).mockClear();
});

function setup(
  options: {
    probeConnected?: boolean;
    used?: number;
    claimed?: number;
    /** The workspace role and the organization's (comma-separated) of the person acting. */
    role?: string;
    orgRole?: string;
    /** What the bridge says about the number, or an error. */
    onWhatsApp?: boolean | Error;
    apifyConnected?: boolean;
    /** Composio is set up on the server. */
    composio?: boolean;
    probe?: Record<string, unknown>;
  } = {},
) {
  const matrixClient = {
    resolveIdentifier: vi.fn(async () => {
      if (options.onWhatsApp instanceof Error) throw options.onWhatsApp;
      return options.onWhatsApp ?? true;
    }),
    ensureUser: vi.fn(async () => {}),
    startLogin: vi.fn(async () => ({ kind: "qr", loginId: "L1", stepId: "S1", data: "qr" })),
    submitLogin: vi.fn(async () => ({ kind: "complete", loginId: "L9" })),
    logins: vi.fn(async () => ["L9"]),
    startChat: vi.fn(async () => ({ roomId: "!probe:x" })),
    joinRoom: vi.fn(async () => {}),
    sendText: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
  };
  const prisma = {
    user: { findUnique: vi.fn(async () => ({ email: "owner@example.test", emailVerified: true })) },
    senderAccount: {
      findFirst: vi.fn(async () =>
        options.probeConnected === false ? null : { connectedAt: new Date("2026-11-01T00:00:00Z") },
      ),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: unknown }) => data),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    signalProbe: {
      // The test asked for by id; the 90-day lookup (by account) finds none.
      findFirst: vi.fn(async ({ where }: { where: { id?: string } }) =>
        where.id ? { ...proposed, ...options.probe } : null,
      ),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => options.used ?? 0),
      updateMany: vi.fn(async () => ({ count: options.claimed ?? 1 })),
      update: vi.fn(async () => ({})),
    },
    matrixChat: { upsert: vi.fn(async () => ({})) },
    connection: {
      findFirst: vi.fn(async () => (options.apifyConnected ? { id: "conn-apify" } : null)),
    },
    space: { findUniqueOrThrow: vi.fn(async () => ({ organizationId: "org-1" })) },
    spaceMember: {
      findUnique: vi.fn(async () => ({
        role: options.role ?? "owner",
        member: { role: options.orgRole ?? "member" },
      })),
    },
  };
  const integrationSettings = {
    resolve: vi.fn(async () => (options.composio === false ? undefined : { execute: vi.fn() })),
  };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
      matrix: { client: matrixClient, channels: ["whatsapp"] },
      integrationSettings,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, prisma, matrixClient };
}

describe("the hidden-customer WhatsApp", () => {
  it("connects under its own Matrix user and is saved as a probe, never a sequence sender", async () => {
    const { client, matrixClient, prisma } = setup();
    await client.senderAccounts.matrixStart({
      channel: "whatsapp",
      acceptedRisk: true,
      purpose: "signal_probe",
    });
    expect(matrixClient.ensureUser).toHaveBeenCalledWith("user-1-probe");
    expect(matrixClient.startLogin).toHaveBeenCalledWith("user-1-probe", "whatsapp", "qr");
    await client.senderAccounts.matrixSubmit({
      channel: "whatsapp",
      purpose: "signal_probe",
      loginId: "L1",
      stepId: "S1",
      values: {},
    });
    expect(prisma.senderAccount.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ purpose: "signal_probe", matrixLoginId: "L9" }),
    });
  });

  it("refuses a probe on any channel but WhatsApp", async () => {
    const { client } = setup();
    await expect(
      client.senderAccounts.matrixStart({
        channel: "linkedin",
        acceptedRisk: true,
        purpose: "signal_probe",
      }),
    ).rejects.toBeDefined();
  });
});

describe("Apify for the signals", () => {
  it("is the workspace's Apify app connected through Composio", async () => {
    const { client, prisma } = setup({ apifyConnected: true });
    expect(await client.signalConnectors.get()).toEqual({
      apify: true,
      apifyAvailable: true,
      whatsappProbe: true,
      canManage: true,
    });
    expect(prisma.connection.findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: "space-1",
        connectorId: "composio",
        provider: "apify",
        status: "connected",
      },
      select: { id: true },
    });
  });

  it("cannot be connected where Composio is not set up", async () => {
    const { client } = setup({ composio: false });
    expect(await client.signalConnectors.get()).toMatchObject({
      apify: false,
      apifyAvailable: false,
    });
  });

  for (const [who, role, orgRole, allowed] of [
    ["the workspace owner", "owner", "member", true],
    ["a workspace admin", "admin", "member", true],
    ["an organization admin", "member", "member,admin", true],
    ["another member", "member", "member", false],
  ] as const) {
    it(`is offered to connect to ${who}: ${allowed}`, async () => {
      const { client } = setup({ role, orgRole });
      expect((await client.signalConnectors.get()).canManage).toBe(allowed);
    });
  }
});

describe("approving a hidden-customer test", () => {
  it("charges it, sends the approved text from the probe user and ties the chat to the test", async () => {
    const { client, matrixClient, prisma } = setup();
    expect(
      await client.signalProbes.approve({ id: "pr-1", message: "Oi, vocês atendem sábado?" }),
    ).toEqual({
      ok: true,
    });
    expect(spendPlatformCredits).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        credits: PLATFORM_ACTION_CREDITS["signal.probe"],
        action: "signal.probe",
        source: "probe:pr-1",
      }),
      expect.any(Date),
    );
    expect(matrixClient.startChat).toHaveBeenCalledWith(
      "user-1-probe",
      "whatsapp",
      "L9",
      "+5511988887777",
    );
    expect(prisma.matrixChat.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ probeId: "pr-1" }) }),
    );
    expect(matrixClient.sendText).toHaveBeenCalledWith(
      "user-1-probe",
      "!probe:x",
      "Oi, vocês atendem sábado?",
      expect.any(String),
    );
  });

  it("sends nothing past the monthly limit", async () => {
    const { client, matrixClient } = setup({ used: 10 });
    expect(await client.signalProbes.approve({ id: "pr-1", message: "Oi" })).toEqual({
      ok: false,
      error: "monthly_limit",
    });
    expect(matrixClient.sendText).not.toHaveBeenCalled();
  });

  it("sends nothing without a connected probe WhatsApp", async () => {
    const { client, matrixClient } = setup({ probeConnected: false });
    expect(await client.signalProbes.approve({ id: "pr-1", message: "Oi" })).toEqual({
      ok: false,
      error: "no_probe_account",
    });
    expect(matrixClient.startChat).not.toHaveBeenCalled();
  });

  it("checks the number on WhatsApp first and charges nothing when it has none", async () => {
    const { client, matrixClient, prisma } = setup({ onWhatsApp: false });
    expect(await client.signalProbes.approve({ id: "pr-1", message: "Oi, editado" })).toEqual({
      ok: false,
      error: "no_whatsapp",
    });
    expect(matrixClient.resolveIdentifier).toHaveBeenCalledWith(
      "user-1-probe",
      "whatsapp",
      "L9",
      "+5511988887777",
    );
    expect(spendPlatformCredits).not.toHaveBeenCalled();
    expect(matrixClient.startChat).not.toHaveBeenCalled();
    expect(prisma.signalProbe.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "pr-1" }),
      data: { status: "no_whatsapp", toPhone: "5511988887777", message: "Oi, editado" },
    });
  });

  it("sends to another number the person gave, once it has WhatsApp", async () => {
    const { client, matrixClient, prisma } = setup({ probe: { status: "no_whatsapp" } });
    expect(
      await client.signalProbes.approve({ id: "pr-1", message: "Oi", phone: "(11) 91234-5678" }),
    ).toEqual({ ok: true });
    expect(matrixClient.resolveIdentifier).toHaveBeenCalledWith(
      "user-1-probe",
      "whatsapp",
      "L9",
      "+5511912345678",
    );
    expect(prisma.signalProbe.updateMany).toHaveBeenCalledWith({
      where: expect.anything(),
      data: expect.objectContaining({ status: "sent", toPhone: "5511912345678" }),
    });
    expect(matrixClient.startChat).toHaveBeenCalledWith(
      "user-1-probe",
      "whatsapp",
      "L9",
      "+5511912345678",
    );
    expect(spendPlatformCredits).toHaveBeenCalledTimes(1);
  });

  it("refuses a number that is not a phone", async () => {
    const { client, matrixClient } = setup();
    expect(
      await client.signalProbes.approve({ id: "pr-1", message: "Oi", phone: "1234-5678" }),
    ).toEqual({ ok: false, error: "invalid_phone" });
    expect(matrixClient.resolveIdentifier).not.toHaveBeenCalled();
    expect(spendPlatformCredits).not.toHaveBeenCalled();
  });

  it("charges nothing when the bridge cannot say whether the number has WhatsApp", async () => {
    const { client, matrixClient } = setup({ onWhatsApp: new Error("bridge down") });
    expect(await client.signalProbes.approve({ id: "pr-1", message: "Oi" })).toEqual({
      ok: false,
      error: "send_failed",
    });
    expect(spendPlatformCredits).not.toHaveBeenCalled();
    expect(matrixClient.startChat).not.toHaveBeenCalled();
  });
});
