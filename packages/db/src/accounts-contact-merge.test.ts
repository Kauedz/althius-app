import { describe, expect, it } from "vitest";
import { addContactToAccount, toContactDto } from "./accounts.js";

/** A small contact table: enough to see who is the same person and what gets filled in. */
function table() {
  const rows: Array<Record<string, unknown>> = [];
  let next = 0;
  const withAccount = (row: Record<string, unknown>) => ({
    handles: [],
    account: { name: "Acme" },
    ...row,
  });
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const prisma = {
    targetContact: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const row = rows.find((candidate) => matches(candidate, where));
        return row ? withAccount(row) : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        rows.filter((row) => matches(row, where)).map(withAccount),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `c-${++next}`, createdAt: new Date(), photo: null, ...data };
        rows.push(row);
        return withAccount(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.find((candidate) => candidate.id === where.id);
        if (!row) throw new Error("not found");
        Object.assign(row, data);
        return withAccount(row);
      },
    },
  };
  return { prisma: prisma as never, rows };
}

const base = { spaceId: "ws", accountId: "acc-1" };
const platform = { source: "platform_ai", confidence: "verified" } as const;

describe("a person of an account is one person, whoever adds them", () => {
  it("records where each detail came from and how sure it is", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      email: "Maria@Acme.test",
      phone: "11912345678",
      linkedinUrl: "https://linkedin.com/in/maria",
      committeeRole: "decision_maker",
      provenance: {
        email: platform,
        phone: { source: "platform_ai", confidence: "probable" },
        linkedinUrl: platform,
      },
    });
    expect(rows[0]).toMatchObject({
      email: "maria@acme.test",
      committeeStatus: "suggested",
      provenance: {
        email: platform,
        phone: { source: "platform_ai", confidence: "probable" },
        linkedinUrl: platform,
      },
    });
  });

  it("only records an origin for the details that were given", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "João Lima",
      linkedinUrl: "https://linkedin.com/in/joao",
      provenance: { email: platform, linkedinUrl: platform },
    });
    expect(rows[0]?.provenance).toEqual({ linkedinUrl: platform });
  });

  it("finds the same person by name and fills in the e-mail and phone found later, without a second row", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      linkedinUrl: "https://www.linkedin.com/in/maria/",
      provenance: { linkedinUrl: platform },
    });
    const filled = await addContactToAccount(prisma, {
      ...base,
      name: "maria souza",
      email: "maria@acme.test",
      phone: "11912345678",
      committeeRole: "influencer",
      provenance: {
        email: { source: "clay", confidence: "verified" },
        phone: { source: "apollo", confidence: "probable" },
      },
    });
    expect(rows).toHaveLength(1);
    expect(filled).toMatchObject({
      email: "maria@acme.test",
      phone: "11912345678",
      committeeRole: "influencer",
      committeeStatus: "suggested",
    });
    // The profile found first keeps its origin; the new details bring theirs.
    expect(toContactDto(filled as never).provenance).toEqual({
      linkedinUrl: platform,
      email: { source: "clay", confidence: "verified" },
      phone: { source: "apollo", confidence: "probable" },
    });
  });

  it("finds the same person by LinkedIn profile, however the address is written", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "M. Souza",
      linkedinUrl: "https://www.linkedin.com/in/maria/",
    });
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      linkedinUrl: "linkedin.com/in/maria?utm=1",
      email: "maria@acme.test",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: "maria@acme.test", name: "M. Souza" });
  });

  it("never replaces what the person already has with what a lookup found", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      email: "maria@acme.test",
      phone: "11900000000",
      provenance: { email: { source: "manual", confidence: "unverified" } },
    });
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      email: "outro@acme.test",
      phone: "11999999999",
      provenance: { email: platform, phone: platform },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: "maria@acme.test", phone: "11900000000" });
    expect(rows[0]?.provenance).toEqual({ email: { source: "manual", confidence: "unverified" } });
  });

  it("keeps two people of one account apart, and the same name in another account", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, { ...base, name: "Maria Souza" });
    await addContactToAccount(prisma, { ...base, name: "Maria Santos" });
    await addContactToAccount(prisma, { ...base, accountId: "acc-2", name: "Maria Souza" });
    expect(rows).toHaveLength(3);
  });

  it("can start a person as a suggestion with no role yet", async () => {
    const { prisma, rows } = table();
    await addContactToAccount(prisma, {
      ...base,
      name: "Maria Souza",
      committeeStatus: "suggested",
    });
    expect(rows[0]).toMatchObject({ committeeRole: null, committeeStatus: "suggested" });
  });

  it("shows no origin for a contact that has none recorded", () => {
    const row = {
      id: "c-1",
      accountId: "acc-1",
      account: { name: "Acme" },
      name: "Maria Souza",
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      photo: null,
      committeeRole: null,
      committeeStatus: null,
      provenance: null,
      createdAt: new Date(),
    };
    expect(toContactDto(row as never).provenance).toBeNull();
  });
});
