import { describe, expect, it, vi } from "vitest";
import { addContactHandle, findContactAddress, removeContactHandle } from "./contact-handles.js";

const contact = {
  id: "c-1",
  email: "ana@acme.com.br",
  phone: "(11) 98765-4321",
  linkedinUrl: null,
  handles: [{ kind: "email", value: "ana.pessoal@gmail.com" }],
};

function setup(found: typeof contact | null = contact) {
  const loaded = { ...contact, account: { name: "Acme" }, handles: [] };
  const targetContact = {
    findFirst: vi.fn(async (args: { include?: unknown }) =>
      found ? (args.include ? loaded : found) : null,
    ),
  };
  const targetContactHandle = {
    create: vi.fn(async () => ({})),
    findFirst: vi.fn(async () => ({ id: "h-1", contactId: "c-1" })),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  };
  return {
    targetContact,
    targetContactHandle,
    prisma: { targetContact, targetContactHandle } as never,
  };
}

describe("findContactAddress", () => {
  it("finds the primary and the other addresses, as the contact wrote them", () => {
    expect(findContactAddress(contact, "phone", "+55 11 98765 4321")).toBe("(11) 98765-4321");
    expect(findContactAddress(contact, "email", "ANA.PESSOAL@gmail.com")).toBe(
      "ana.pessoal@gmail.com",
    );
    expect(findContactAddress(contact, "email", "outro@acme.com.br")).toBeNull();
    expect(findContactAddress(contact, "linkedin", "linkedin.com/in/ana")).toBeNull();
  });
});

describe("addContactHandle", () => {
  it("adds a new number after the ones the contact has", async () => {
    const { prisma, targetContactHandle } = setup();
    const result = await addContactHandle(prisma, "ws", {
      contactId: "c-1",
      kind: "phone",
      value: " (11) 3333-4444 ",
      label: "Comercial",
    });
    expect(result.ok).toBe(true);
    expect(targetContactHandle.create).toHaveBeenCalledWith({
      data: {
        spaceId: "ws",
        contactId: "c-1",
        kind: "phone",
        value: "(11) 3333-4444",
        label: "Comercial",
        position: 1,
      },
    });
  });

  it("keeps an e-mail in lower case", async () => {
    const { prisma, targetContactHandle } = setup();
    await addContactHandle(prisma, "ws", { contactId: "c-1", kind: "email", value: "Ana@Acme.io" });
    expect(targetContactHandle.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ value: "ana@acme.io", label: null }),
    });
  });

  it("changes nothing for an address the contact already has", async () => {
    const { prisma, targetContactHandle } = setup();
    const result = await addContactHandle(prisma, "ws", {
      contactId: "c-1",
      kind: "phone",
      value: "11987654321",
    });
    expect(result.ok).toBe(true);
    expect(targetContactHandle.create).not.toHaveBeenCalled();
  });

  it("treats a twin written at the same moment as the same address", async () => {
    const { prisma, targetContactHandle } = setup();
    targetContactHandle.create.mockRejectedValueOnce(
      Object.assign(new Error("u"), { code: "P2002" }),
    );
    const result = await addContactHandle(prisma, "ws", {
      contactId: "c-1",
      kind: "phone",
      value: "(11) 3333-4444",
    });
    expect(result.ok).toBe(true);
  });

  it("refuses what is no address and a contact of another space", async () => {
    const { prisma } = setup();
    expect(
      await addContactHandle(prisma, "ws", { contactId: "c-1", kind: "email", value: "ana" }),
    ).toEqual({ ok: false, error: "That is not an e-mail address." });
    expect(
      await addContactHandle(prisma, "ws", { contactId: "c-1", kind: "linkedin", value: "ana" }),
    ).toEqual({ ok: false, error: "That is not a LinkedIn profile." });
    const other = setup(null);
    expect(
      await addContactHandle(other.prisma, "ws", {
        contactId: "c-9",
        kind: "phone",
        value: "(11) 3333-4444",
      }),
    ).toEqual({ ok: false, error: "Contact not found." });
  });
});

describe("removeContactHandle", () => {
  it("removes a handle of the space and hands the contact back", async () => {
    const { prisma, targetContactHandle } = setup();
    const result = await removeContactHandle(prisma, "ws", { id: "h-1" });
    expect(targetContactHandle.deleteMany).toHaveBeenCalledWith({
      where: { id: "h-1", spaceId: "ws" },
    });
    expect(result.ok && result.value.account.name).toBe("Acme");
  });

  it("refuses a handle it cannot find in the space", async () => {
    const { prisma, targetContactHandle } = setup();
    targetContactHandle.findFirst.mockResolvedValueOnce(null as never);
    expect(await removeContactHandle(prisma, "ws", { id: "h-9" })).toEqual({
      ok: false,
      error: "Address not found.",
    });
    expect(targetContactHandle.deleteMany).not.toHaveBeenCalled();
  });
});
