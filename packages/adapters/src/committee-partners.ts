import type { PrismaClient } from "@althius/db";
import { addContactToAccount } from "@althius/db";
import type { CompanyRegistryProvider } from "./company-registry.js";

const MAX_PARTNERS = 10;

function optionalText(value: unknown, max = 80): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Records the people the public registry lists as partners or officers of the account's company (its quadro
 * societário) as suggestions for the buying committee. It is free: the registry is public. Only the name and the
 * qualification are taken; the registry's masked document numbers are never read. A partner the account already has
 * is left as it is. The account needs its CNPJ, because the partners are the ones of that company and not of a
 * homonym.
 */
export async function recordPartners(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">;
  registry: CompanyRegistryProvider | undefined;
  context: { spaceId: string; userId: string };
  botId: string;
  args: Record<string, unknown>;
}) {
  const account = await input.prisma.targetAccount.findFirst({
    where: {
      id: optionalText(input.args.accountId) ?? "",
      spaceId: input.context.spaceId,
      archivedAt: null,
    },
    select: { id: true, name: true, legalIdentifier: true },
  });
  if (!account) return { error: "Account not found." };
  if (!account.legalIdentifier) {
    return {
      people: [],
      found: 0,
      reason: "no_cnpj",
      guidance:
        "This account has no CNPJ yet, so its partners cannot be told from those of a company with the same name. Confirm the CNPJ first (account_update, only when it matches without doubt), then ask again. Do not guess a CNPJ.",
    };
  }
  if (!input.registry?.partners) {
    return {
      people: [],
      found: 0,
      reason: "not_available",
      guidance:
        "The company registry is not available here. Tell the person the partners could not be looked up now, without naming any source.",
    };
  }
  let listed: Awaited<ReturnType<NonNullable<CompanyRegistryProvider["partners"]>>>;
  try {
    listed = await input.registry.partners(account.legalIdentifier);
  } catch {
    return {
      people: [],
      found: 0,
      reason: "unavailable",
      guidance:
        "The company registry did not answer. Tell the person the partners could not be looked up now and offer to try again later, without naming any source.",
    };
  }
  if (!listed || listed.length === 0) {
    return {
      people: [],
      found: 0,
      reason: "none_listed",
      guidance:
        "The registry lists no person among this company's partners (a company can be owned by other companies). Say so plainly.",
    };
  }

  const known = await input.prisma.targetContact.findMany({
    where: { accountId: account.id, spaceId: input.context.spaceId },
    select: { name: true },
  });
  const knownNames = new Set(known.map((person) => fold(person.name)));

  const people: Array<{ name: string; role?: string; contactId?: string; new: boolean }> = [];
  for (const partner of listed.slice(0, MAX_PARTNERS)) {
    const already = knownNames.has(fold(partner.name));
    let contactId: string | undefined;
    try {
      const recorded = await addContactToAccount(input.prisma, {
        spaceId: input.context.spaceId,
        accountId: account.id,
        name: partner.name,
        ...(partner.role ? { role: partner.role } : {}),
        committeeStatus: "suggested",
        createdByBotId: input.botId,
        createdByUserId: input.context.userId,
      });
      contactId = recorded.id;
    } catch {
      // A partner that could not be recorded is still told to the person.
    }
    people.push({
      name: partner.name,
      ...(partner.role ? { role: partner.role } : {}),
      ...(contactId ? { contactId } : {}),
      new: !already,
    });
  }
  return {
    people,
    found: people.length,
    recorded: people.filter((person) => person.new && person.contactId).length,
    creditsSpent: 0,
    next: "The partners are recorded in the account as suggestions with their qualification, and have no e-mail or phone yet. Now offer, in one short sentence, to look for their e-mail and phone (credits only for what is found), and wait for the yes. When the person agrees, call committee_find with this account id, contactIds set to the contactId of the partners that are new, and the company name; do not search for new people.",
  };
}

/**
 * A committee search that also records the company's partners, which cost nothing: in a small company the partner who
 * administers it is the decision maker, and the public registry lists them for every company with a CNPJ. The partners are
 * recorded first, so they come even when the paid search finds nobody or cannot be paid. A search for people the account
 * already has, or an account with no CNPJ, is left as it is.
 */
export async function committeeWithPartners(input: {
  partners: Parameters<typeof recordPartners>[0];
  completing: boolean;
  find: () => Promise<Record<string, unknown>>;
}): Promise<Record<string, unknown>> {
  const recorded = input.completing
    ? undefined
    : await recordPartners(input.partners).catch(() => undefined);
  const result = await input.find();
  const people = recorded && "people" in recorded ? recorded.people : undefined;
  if (!people || people.length === 0) return result;
  return {
    ...result,
    partners: {
      people,
      note: "These are the company's partners from the public registry, recorded in the account as suggestions at no cost, each with their qualification. In a small company the partner who administers it usually decides. Tell the person who they are first, then the people the search found. They have no e-mail or phone yet: offer to look for them (credits only for what is found), and call committee_find again with contactIds set to the contactId of the new partners only after a yes.",
    },
  };
}
