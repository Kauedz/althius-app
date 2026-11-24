import { describe, expect, it, vi } from "vitest";
import { adoptMatrixPortal } from "./matrix-portals.js";

const portal = (overrides: Record<string, unknown> = {}) => ({
  roomId: "!r",
  userId: "u1",
  channel: "whatsapp",
  personMxid: "@whatsapp_lid-9:althius.local",
  phone: "+5511987654321",
  createdAt: new Date(),
  ...overrides,
});

function setup(options: {
  portal?: ReturnType<typeof portal> | null;
  chat?: Record<string, unknown> | null;
  person?: Record<string, unknown> | null;
  contacts?: Array<{ id: string; spaceId: string; accountId: string; phone: string }>;
  handles?: Array<{ value: string; contact: { id: string; spaceId: string; accountId: string } }>;
  ownAccounts?: string[];
}) {
  const upsert = vi.fn(async () => ({}));
  const prisma = {
    matrixPortal: {
      findUnique: vi.fn(async () => (options.portal === undefined ? portal() : options.portal)),
      delete: vi.fn(async () => ({})),
    },
    matrixChat: { findFirst: vi.fn(async () => options.chat ?? null), upsert },
    matrixPerson: { findUnique: vi.fn(async () => options.person ?? null) },
    spaceMember: { findMany: vi.fn(async () => [{ spaceId: "ws" }]) },
    targetContact: { findMany: vi.fn(async () => options.contacts ?? []) },
    targetContactHandle: { findMany: vi.fn(async () => options.handles ?? []) },
    targetAccount: {
      findMany: vi.fn(async () => (options.ownAccounts ?? []).map((id) => ({ id }))),
    },
  };
  return { prisma: prisma as never, upsert, raw: prisma };
}

const remembered = (upsert: ReturnType<typeof vi.fn>) =>
  (upsert.mock.calls[0] as unknown as [{ create: Record<string, unknown> }] | undefined)?.[0]
    .create;

describe("adoptMatrixPortal", () => {
  it("ties the chat to the contact the same person already talks to in another chat", async () => {
    const { prisma, upsert } = setup({
      chat: { spaceId: "ws", accountId: "acc-1", contactId: "c-1", address: "+55 11 98765-4321" },
    });
    expect(await adoptMatrixPortal(prisma, "!r")).toBe("adopted");
    expect(remembered(upsert)).toMatchObject({
      roomId: "!r",
      userId: "u1",
      accountId: "acc-1",
      contactId: "c-1",
      channel: "whatsapp",
      personMxid: "@whatsapp_lid-9:althius.local",
    });
  });

  it("ties a LinkedIn chat to the person an invitation went to", async () => {
    const { prisma, upsert } = setup({
      portal: portal({
        channel: "linkedin",
        personMxid: "@linkedin_ACoAA:althius.local",
        phone: null,
      }),
      person: {
        spaceId: "ws",
        accountId: "acc-2",
        contactId: "c-2",
        address: "https://linkedin.com/in/ana",
      },
    });
    expect(await adoptMatrixPortal(prisma, "!r")).toBe("adopted");
    expect(remembered(upsert)).toMatchObject({
      accountId: "acc-2",
      contactId: "c-2",
      channel: "linkedin",
    });
  });

  it("ties the chat to the one contact whose phone it is, however the phone is written", async () => {
    const { prisma, upsert } = setup({
      contacts: [{ id: "c-3", spaceId: "ws", accountId: "acc-3", phone: "(11) 98765-4321" }],
    });
    expect(await adoptMatrixPortal(prisma, "!r")).toBe("adopted");
    expect(remembered(upsert)).toMatchObject({ accountId: "acc-3", contactId: "c-3" });
  });

  it("prefers the person's own account when two contacts share the phone", async () => {
    const { prisma, upsert } = setup({
      contacts: [{ id: "c-4", spaceId: "ws", accountId: "acc-4", phone: "11987654321" }],
      handles: [
        { value: "+55 11 98765-4321", contact: { id: "c-5", spaceId: "ws", accountId: "acc-5" } },
      ],
      ownAccounts: ["acc-5"],
    });
    expect(await adoptMatrixPortal(prisma, "!r")).toBe("adopted");
    expect(remembered(upsert)).toMatchObject({ contactId: "c-5" });
  });

  it("guesses nothing when the phone fits two contacts of other people", async () => {
    const { prisma, upsert } = setup({
      contacts: [
        { id: "c-6", spaceId: "ws", accountId: "acc-6", phone: "11987654321" },
        { id: "c-7", spaceId: "ws", accountId: "acc-7", phone: "+5511987654321" },
      ],
    });
    expect(await adoptMatrixPortal(prisma, "!r")).toBe("unknown");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("keeps waiting when nothing tells the contact, and ignores a room it never kept", async () => {
    expect(await adoptMatrixPortal(setup({ contacts: [] }).prisma, "!r")).toBe("unknown");
    expect(await adoptMatrixPortal(setup({ portal: null }).prisma, "!r")).toBe("unknown");
  });
});
