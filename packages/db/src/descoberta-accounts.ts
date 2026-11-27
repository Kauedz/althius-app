import type { CompanyRegistry } from "@althius/contracts";
import { withRegistryContact } from "@althius/contracts";
import { receitaPartnersOf, receitaPhoneOf } from "./descoberta-base.js";
import type { Prisma, PrismaClient } from "./generated/prisma/client.js";

type Db = Pick<PrismaClient, "$queryRaw" | "targetAccount" | "targetContact">;

const folded = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** The account's registry as stored, as stored: every field is kept, only contacts are added. */
function registryOf(account: { name: string; registryData: unknown }): Partial<CompanyRegistry> {
  const raw = account.registryData;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Partial<CompanyRegistry>;
  }
  return { legalName: account.name, status: "ATIVA" };
}

/** Copies Receita partners not yet on the account (matched by folded name) as TargetContacts. */
async function copyReceitaPartnersToAccount(
  prisma: Db,
  input: {
    spaceId: string;
    accountId: string;
    cnpj: string;
    userId?: string | null;
    dryRun?: boolean;
  },
): Promise<number> {
  const root = input.cnpj.replace(/\D/g, "").slice(0, 8);
  const partners = root.length === 8 ? await receitaPartnersOf(prisma, root) : [];
  if (partners.length === 0) return 0;
  const existing = await prisma.targetContact.findMany({
    where: { accountId: input.accountId, spaceId: input.spaceId },
    select: { name: true },
  });
  const known = new Set(existing.map((row) => folded(row.name)));
  const fresh = partners.filter((partner) => {
    const key = folded(partner.name);
    if (!key || known.has(key)) return false;
    known.add(key);
    return true;
  });
  if (fresh.length > 0 && !input.dryRun) {
    await prisma.targetContact.createMany({
      data: fresh.map((partner) => ({
        spaceId: input.spaceId,
        accountId: input.accountId,
        name: partner.name,
        role: partner.qualificationText ?? null,
        ...(input.userId ? { createdByUserId: input.userId } : {}),
      })),
    });
  }
  return fresh.length;
}

/**
 * What the Receita base knows about a company, on its account: the phone in the company's own contact fields (source
 * "receita", never replacing one already there) and every partner as a person of the account. People already on the
 * account, by name, are not added twice.
 */
export async function addReceitaDetailsToAccount(
  prisma: Db,
  input: { spaceId: string; accountId: string; cnpj: string; userId?: string | null },
): Promise<{ phone: boolean; people: number }> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { name: true, registryData: true },
  });
  if (!account) return { phone: false, people: 0 };
  const phone = await receitaPhoneOf(prisma, input.cnpj);
  let phoneAdded = false;
  if (phone) {
    const before = registryOf(account);
    const after = withRegistryContact(before, "phone", phone, "receita");
    if (after !== before) {
      await prisma.targetAccount.updateMany({
        where: { id: input.accountId, spaceId: input.spaceId },
        data: { registryData: after as Prisma.InputJsonValue },
      });
      phoneAdded = true;
    }
  }
  const people = await copyReceitaPartnersToAccount(prisma, input);
  return { phone: phoneAdded, people };
}

async function forEachAccountWithCnpj(
  prisma: Db,
  options: { spaceId?: string; batch?: number },
  visit: (account: {
    id: string;
    spaceId: string;
    name: string;
    legalIdentifier: string;
    registryData: unknown;
  }) => Promise<void>,
): Promise<number> {
  const batch = options.batch ?? 200;
  let cursor: string | undefined;
  let scanned = 0;
  for (;;) {
    const accounts = await prisma.targetAccount.findMany({
      where: {
        legalIdentifier: { not: null },
        ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      },
      select: { id: true, spaceId: true, name: true, legalIdentifier: true, registryData: true },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (accounts.length === 0) break;
    for (const account of accounts) {
      scanned += 1;
      await visit({ ...account, legalIdentifier: account.legalIdentifier! });
    }
    cursor = accounts[accounts.length - 1]!.id;
  }
  return scanned;
}

/**
 * Copies the Receita phone onto accounts added before it was copied: every account with a CNPJ whose company has a
 * Receita phone not yet among its contacts. Returns how many accounts changed.
 */
export async function backfillReceitaPhones(
  prisma: Db,
  options: { spaceId?: string; batch?: number } = {},
): Promise<{ scanned: number; updated: number }> {
  let updated = 0;
  const scanned = await forEachAccountWithCnpj(prisma, options, async (account) => {
    const phone = await receitaPhoneOf(prisma, account.legalIdentifier);
    if (!phone) return;
    const before = registryOf(account);
    const after = withRegistryContact(before, "phone", phone, "receita");
    if (after === before) return;
    await prisma.targetAccount.update({
      where: { id: account.id },
      data: { registryData: after as Prisma.InputJsonValue },
    });
    updated += 1;
  });
  return { scanned, updated };
}

/**
 * Copies Receita partners onto accounts added before Descoberta copied them. Safe to run more than once: people
 * already on the account (matched by folded name) are skipped. Run only after `cnpj_partners` finishes loading.
 */
export async function backfillReceitaPartners(
  prisma: Db,
  options: { spaceId?: string; batch?: number; dryRun?: boolean } = {},
): Promise<{ scanned: number; updatedAccounts: number; partnersAdded: number }> {
  let updatedAccounts = 0;
  let partnersAdded = 0;
  const scanned = await forEachAccountWithCnpj(prisma, options, async (account) => {
    const added = await copyReceitaPartnersToAccount(prisma, {
      spaceId: account.spaceId,
      accountId: account.id,
      cnpj: account.legalIdentifier,
      dryRun: options.dryRun,
    });
    if (added > 0) {
      updatedAccounts += 1;
      partnersAdded += added;
    }
  });
  return { scanned, updatedAccounts, partnersAdded };
}
