import type { Actor } from "@althius/contracts";
import { spendPlatformCredits } from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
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

function setup(options: { probeConnected?: boolean; used?: number; claimed?: number } = {}) {
  const matrixClient = {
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
        where.id ? proposed : null,
      ),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => options.used ?? 0),
      updateMany: vi.fn(async () => ({ count: options.claimed ?? 1 })),
      update: vi.fn(async () => ({})),
    },
    matrixChat: { upsert: vi.fn(async () => ({})) },
    space: { findUniqueOrThrow: vi.fn(async () => ({ organizationId: "org-1" })) },
    spaceMember: { findUnique: vi.fn(async () => ({ role: "owner" })) },
  };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
      matrix: { client: matrixClient, channels: ["whatsapp"] },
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
      expect.objectContaining({ credits: 5, action: "signal.probe", source: "probe:pr-1" }),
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
});
