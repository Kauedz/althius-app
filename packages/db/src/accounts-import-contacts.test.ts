import { describe, expect, it, vi } from "vitest";
import { importAccounts } from "./accounts-import.js";

function setup(options: { account?: { id: string } | null; contact?: { id: string } | null }) {
  const accountCreate = vi.fn(async ({ data }: { data: { name: string } }) => ({
    id: "new-account",
    ...data,
  }));
  const contactCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "new-contact",
    ...data,
  }));
  const contactFind = vi.fn(async () => options.contact ?? null);
  const prisma = {
    targetAccount: {
      findFirst: vi.fn(async () => options.account ?? null),
      create: accountCreate,
    },
    targetContact: {
      findFirst: contactFind,
      findMany: vi.fn(async () => []),
      create: contactCreate,
    },
  };
  return { prisma: prisma as never, accountCreate, contactCreate, contactFind };
}

const row = {
  name: "Acme Solar",
  domain: "acme.test",
  contactName: "Maria Souza",
  contactRole: "Compras",
  contactEmail: "Maria@Acme.test",
  contactPhone: "11 91234-5678",
  contactLinkedin: "linkedin.com/in/maria",
};

describe("importAccounts with contacts", () => {
  it("makes the company and the person under it", async () => {
    const { prisma, accountCreate, contactCreate } = setup({});
    const result = await importAccounts(prisma, "space-1", [row], {});
    expect(result).toEqual({
      created: 1,
      existing: 0,
      contactsCreated: 1,
      contactsExisting: 0,
      rejected: [],
    });
    expect(accountCreate).toHaveBeenCalledTimes(1);
    expect(contactCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: "new-account",
        name: "Maria Souza",
        role: "Compras",
        email: "maria@acme.test",
        phone: "11 91234-5678",
        linkedinUrl: "linkedin.com/in/maria",
      }),
      include: expect.anything(),
    });
  });

  it("adds the person to a company that is already there, without making it again", async () => {
    const { prisma, accountCreate, contactCreate } = setup({ account: { id: "acc-1" } });
    const result = await importAccounts(prisma, "space-1", [row], {});
    expect(result).toMatchObject({ created: 0, existing: 1, contactsCreated: 1 });
    expect(accountCreate).not.toHaveBeenCalled();
    expect(contactCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ accountId: "acc-1" }),
      include: expect.anything(),
    });
  });

  it("leaves a person the company already has as it is, so the same file twice changes nothing", async () => {
    const { prisma, contactCreate } = setup({
      account: { id: "acc-1" },
      contact: { id: "contact-1" },
    });
    const result = await importAccounts(prisma, "space-1", [row], {});
    expect(result).toMatchObject({ contactsCreated: 0, contactsExisting: 1 });
    expect(contactCreate).not.toHaveBeenCalled();
  });

  it("refuses a line with a person that cannot be made, without making its company", async () => {
    const { prisma, accountCreate } = setup({});
    const result = await importAccounts(
      prisma,
      "space-1",
      [
        { name: "A", contactEmail: "ana@a.test" },
        { name: "B", contactName: "Bia", contactEmail: "not-an-email" },
      ],
      {},
    );
    expect(result.rejected).toEqual([
      { row: 1, reason: "Contact without a name" },
      { row: 2, reason: "Invalid e-mail" },
    ]);
    expect(result.created).toBe(0);
    expect(accountCreate).not.toHaveBeenCalled();
  });

  it("keeps a line with no person working as before", async () => {
    const { prisma, contactCreate } = setup({});
    const result = await importAccounts(prisma, "space-1", [{ name: "Solo Ltda" }], {});
    expect(result).toMatchObject({ created: 1, contactsCreated: 0, contactsExisting: 0 });
    expect(contactCreate).not.toHaveBeenCalled();
  });
});
