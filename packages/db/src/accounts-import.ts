import type { ImportAccountsOutput, ImportRow } from "@althius/contracts";
import { ACCOUNT_NAME_MAX_LENGTH, normalizeDomain } from "@althius/contracts";
import { addContactToAccount, createAccountWithDomain } from "./accounts.js";
import type { PrismaClient } from "./client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Creates the accounts an imported file lists, and the people it lists under each. A website already in the space, or a site-less name
 * already there, counts as existing and is left alone, so importing the same file twice changes
 * nothing. A bad line is refused with its reason and does not stop the rest.
 */
export async function importAccounts(
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">,
  spaceId: string,
  rows: ImportRow[],
  creator: Creator,
): Promise<ImportAccountsOutput> {
  const result: ImportAccountsOutput = {
    created: 0,
    existing: 0,
    contactsCreated: 0,
    contactsExisting: 0,
    rejected: [],
  };
  for (const [index, row] of rows.entries()) {
    const reject = (reason: string) => result.rejected.push({ row: index + 1, reason });
    const name = row.name.trim();
    if (!name) {
      reject("Missing name");
      continue;
    }
    if (name.length > ACCOUNT_NAME_MAX_LENGTH) {
      reject("Name too long");
      continue;
    }
    const domain = row.domain?.trim() ? normalizeDomain(row.domain) : null;
    if (row.domain?.trim() && !domain) {
      reject("Invalid website");
      continue;
    }
    const contactName = row.contactName?.trim();
    const contactEmail = row.contactEmail?.trim().toLowerCase();
    if (contactName && contactName.length > 200) {
      reject("Contact name too long");
      continue;
    }
    if (!contactName && (contactEmail || row.contactPhone?.trim() || row.contactRole?.trim())) {
      reject("Contact without a name");
      continue;
    }
    if (contactEmail && !EMAIL.test(contactEmail)) {
      reject("Invalid e-mail");
      continue;
    }
    const existing = domain
      ? await prisma.targetAccount.findFirst({ where: { spaceId, domain }, select: { id: true } })
      : await prisma.targetAccount.findFirst({
          where: { spaceId, domain: null, name: { equals: name, mode: "insensitive" } },
          select: { id: true },
        });
    let accountId: string;
    if (existing) {
      result.existing += 1;
      accountId = existing.id;
    } else {
      const account = await createAccountWithDomain(prisma, {
        spaceId,
        name,
        domain,
        segment: row.segment?.trim() || null,
        fit: row.fit ?? null,
        ...creator,
      });
      result.created += 1;
      accountId = account.id;
    }
    if (!contactName) continue;
    // A person already on the company, by e-mail or, without one, by name, is left as it is.
    const known = await prisma.targetContact.findFirst({
      where: {
        accountId,
        spaceId,
        ...(contactEmail
          ? { email: contactEmail }
          : { name: { equals: contactName, mode: "insensitive" as const } }),
      },
      select: { id: true },
    });
    if (known) {
      result.contactsExisting += 1;
      continue;
    }
    await addContactToAccount(prisma, {
      spaceId,
      accountId,
      name: contactName,
      role: row.contactRole?.trim() || undefined,
      email: contactEmail || undefined,
      phone: row.contactPhone?.trim() || undefined,
      linkedinUrl: row.contactLinkedin?.trim() || undefined,
      ...creator,
    });
    result.contactsCreated += 1;
  }
  return result;
}
