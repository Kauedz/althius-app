import type { ImportAccountsOutput, ImportRow } from "@althius/contracts";
import { ACCOUNT_NAME_MAX_LENGTH, normalizeCnpj, normalizeDomain } from "@althius/contracts";
import { addContactToAccount, createAccountWithDomain } from "./accounts.js";
import type { PrismaClient } from "./client.js";

type Creator = { createdByBotId?: string | null; createdByUserId?: string | null };

export type ImportAccountsOptions = {
  /** Resume from this 0-based row index without reprocessing earlier rows. */
  startIndex?: number | undefined;
  /** Carry forward counters collected before a timeout/retry. */
  initialResult?: ImportAccountsOutput | undefined;
  /** Checkpoint callback invoked after each row is settled. */
  onRowProcessed?:
    | ((nextIndex: number, snapshot: ImportAccountsOutput) => Promise<void> | void)
    | undefined;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cloneImportResult(source?: ImportAccountsOutput): ImportAccountsOutput {
  if (!source) {
    return {
      created: 0,
      existing: 0,
      contactsCreated: 0,
      contactsExisting: 0,
      rejected: [],
    };
  }
  return {
    created: source.created,
    existing: source.existing,
    contactsCreated: source.contactsCreated,
    contactsExisting: source.contactsExisting,
    rejected: source.rejected.map((entry) => ({ ...entry })),
  };
}

/**
 * Creates the accounts an imported file lists, and the people it lists under each. A CNPJ,
 * website already in the space, or a site-less name already there counts as existing and is left
 * alone (filling an empty CNPJ when matched by domain/name), so importing the same file twice
 * changes nothing. A bad line is refused with its reason and does not stop the rest.
 */
export async function importAccounts(
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">,
  spaceId: string,
  rows: ImportRow[],
  creator: Creator,
  options?: ImportAccountsOptions,
): Promise<ImportAccountsOutput> {
  const result = cloneImportResult(options?.initialResult);
  const startIndex = Math.max(0, Math.trunc(options?.startIndex ?? 0));
  const seenAccountByCnpj = new Map<string, string>();
  const seenAccountByDomain = new Map<string, string>();
  const seenAccountByName = new Map<string, string>();

  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index]!;
    const reject = (reason: string) => result.rejected.push({ row: index + 1, reason });
    const name = row.name.trim();
    if (!name) {
      reject("Missing name");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    if (name.length > ACCOUNT_NAME_MAX_LENGTH) {
      reject("Name too long");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    const rawCnpj = row.cnpj?.trim();
    const cnpj = rawCnpj ? normalizeCnpj(rawCnpj) : null;
    if (rawCnpj && !cnpj) {
      reject("Invalid CNPJ");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    const domain = row.domain?.trim() ? normalizeDomain(row.domain) : null;
    if (row.domain?.trim() && !domain) {
      reject("Invalid website");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    const contactName = row.contactName?.trim();
    const contactEmail = row.contactEmail?.trim().toLowerCase();
    if (contactName && contactName.length > 200) {
      reject("Contact name too long");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    if (!contactName && (contactEmail || row.contactPhone?.trim() || row.contactRole?.trim())) {
      reject("Contact without a name");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }
    if (contactEmail && !EMAIL.test(contactEmail)) {
      reject("Invalid e-mail");
      await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
      continue;
    }

    const nameKey = name.toLowerCase();
    let existingId: string | null =
      (cnpj ? seenAccountByCnpj.get(cnpj) : undefined) ??
      (domain ? seenAccountByDomain.get(domain) : undefined) ??
      (!domain && !cnpj ? seenAccountByName.get(nameKey) : undefined) ??
      null;
    let existingLegalIdentifier: string | null | undefined;

    if (!existingId && cnpj) {
      const byCnpj = await prisma.targetAccount.findFirst({
        where: { spaceId, legalIdentifier: cnpj },
        select: { id: true, legalIdentifier: true },
      });
      if (byCnpj) {
        existingId = byCnpj.id;
        existingLegalIdentifier = byCnpj.legalIdentifier;
      }
    }
    if (!existingId && domain) {
      const byDomain = await prisma.targetAccount.findFirst({
        where: { spaceId, domain },
        select: { id: true, legalIdentifier: true },
      });
      if (byDomain) {
        existingId = byDomain.id;
        existingLegalIdentifier = byDomain.legalIdentifier;
      }
    }
    if (!existingId && !domain) {
      const byName = await prisma.targetAccount.findFirst({
        where: { spaceId, domain: null, name: { equals: name, mode: "insensitive" } },
        select: { id: true, legalIdentifier: true },
      });
      if (byName) {
        existingId = byName.id;
        existingLegalIdentifier = byName.legalIdentifier;
      }
    }

    let accountId: string;
    if (existingId) {
      result.existing += 1;
      accountId = existingId;
      if (
        cnpj &&
        !existingLegalIdentifier &&
        typeof prisma.targetAccount.updateMany === "function"
      ) {
        await prisma.targetAccount
          .updateMany({
            where: { id: accountId, spaceId, legalIdentifier: null },
            data: { legalIdentifier: cnpj },
          })
          .catch(() => undefined);
      }
    } else {
      const location =
        row.city?.trim() || row.state?.trim()
          ? {
              country: "BR",
              source: "import",
              ...(row.city?.trim() ? { city: row.city.trim() } : {}),
              ...(row.state?.trim() ? { state: row.state.trim().toUpperCase() } : {}),
            }
          : undefined;
      const registryData = row.size?.trim()
        ? { legalName: name, status: "ATIVA", size: row.size.trim() }
        : undefined;
      const account = await createAccountWithDomain(prisma, {
        spaceId,
        name,
        domain,
        legalIdentifier: cnpj,
        ...(location ? { location } : {}),
        ...(registryData ? { registryData } : {}),
        segment: row.segment?.trim() || null,
        fit: row.fit ?? null,
        ...creator,
      });
      result.created += 1;
      accountId = account.id;
    }

    if (cnpj) seenAccountByCnpj.set(cnpj, accountId);
    if (domain) seenAccountByDomain.set(domain, accountId);
    if (!domain && !cnpj) seenAccountByName.set(nameKey, accountId);

    if (contactName) {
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
      } else {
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
    }

    await options?.onRowProcessed?.(index + 1, cloneImportResult(result));
  }
  return result;
}
