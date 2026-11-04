import type { ImportAccountsOutput, ImportRow } from "@althius/contracts";
import { ACCOUNT_NAME_MAX_LENGTH, normalizeDomain } from "@althius/contracts";
import { createAccountWithDomain } from "./accounts.js";
import type { PrismaClient } from "./client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

/**
 * Creates the accounts an imported file lists. A website already in the space, or a site-less name
 * already there, counts as existing and is left alone, so importing the same file twice changes
 * nothing. A bad line is refused with its reason and does not stop the rest.
 */
export async function importAccounts(
  prisma: Pick<PrismaClient, "targetAccount">,
  spaceId: string,
  rows: ImportRow[],
  creator: Creator,
): Promise<ImportAccountsOutput> {
  const result: ImportAccountsOutput = { created: 0, existing: 0, rejected: [] };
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
    const existing = domain
      ? await prisma.targetAccount.findFirst({ where: { spaceId, domain }, select: { id: true } })
      : await prisma.targetAccount.findFirst({
          where: { spaceId, domain: null, name: { equals: name, mode: "insensitive" } },
          select: { id: true },
        });
    if (existing) {
      result.existing += 1;
      continue;
    }
    await createAccountWithDomain(prisma, {
      spaceId,
      name,
      domain,
      segment: row.segment?.trim() || null,
      fit: row.fit ?? null,
      ...creator,
    });
    result.created += 1;
  }
  return result;
}
