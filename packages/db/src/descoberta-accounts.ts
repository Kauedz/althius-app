import {
  type CompanyRegistry,
  CompanyRegistrySchema,
  withRegistryContact,
} from "@althius/contracts";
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
  const root = input.cnpj.replace(/\D/g, "").slice(0, 8);
  const partners = root.length === 8 ? await receitaPartnersOf(prisma, root) : [];
  if (partners.length === 0) return { phone: phoneAdded, people: 0 };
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
  if (fresh.length > 0) {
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
  return { phone: phoneAdded, people: fresh.length };
}

/**
 * Copies the Receita phone onto accounts added before it was copied: every account with a CNPJ whose company has a
 * Receita phone not yet among its contacts. Returns how many accounts changed.
 */
export async function backfillReceitaPhones(
  prisma: Db,
  options: { spaceId?: string; batch?: number } = {},
): Promise<{ scanned: number; updated: number }> {
  const batch = options.batch ?? 200;
  let cursor: string | undefined;
  let scanned = 0;
  let updated = 0;
  for (;;) {
    const accounts = await prisma.targetAccount.findMany({
      where: {
        legalIdentifier: { not: null },
        ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      },
      select: { id: true, name: true, legalIdentifier: true, registryData: true },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (accounts.length === 0) break;
    for (const account of accounts) {
      scanned += 1;
      const phone = await receitaPhoneOf(prisma, account.legalIdentifier!);
      if (!phone) continue;
      const before = registryOf(account);
      const after = withRegistryContact(before, "phone", phone, "receita");
      if (after === before) continue;
      await prisma.targetAccount.update({
        where: { id: account.id },
        data: { registryData: after as Prisma.InputJsonValue },
      });
      updated += 1;
    }
    cursor = accounts[accounts.length - 1]!.id;
  }
  return { scanned, updated };
}
