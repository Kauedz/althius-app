import type { ContactDatumOrigin } from "@althius/contracts";
import {
  COMMITTEE_MEMBER_CREDITS,
  normalizeCompanyName,
  normalizeDomain,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { addContactToAccount } from "@althius/db";
import { getLogger } from "@althius/logging";
import { findCommitteeCandidates } from "./committee-fallback.js";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";
import { enrichmentBotError } from "./enrichment.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";

const NO_PEOPLE = "people is a number from 1 to 10.";
const DEFAULT_PEOPLE = 3;
const MAX_PEOPLE = 10;
const MAX_ROLES = 5;
/** What a person's search may bring besides the profile; each one is looked for, and charged, only when asked for. */
const DETAILS = ["email", "phone"] as const;

/**
 * Whether a contact name is a generic department, role, or generic email (e.g. "Atendimento...", "Contato comercial...", "contato@...").
 * Such entries must never be treated or saved as human committee contacts.
 */
export function isGenericContactName(name: string): boolean {
  if (!name?.trim()) return true;
  const clean = name.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (
    /^(atendimento|contato\s+comercial|comercial|sac|suporte|vendas|contato)(\s|[-—–:/]|$)/i.test(
      clean,
    )
  ) {
    return true;
  }
  if (/^(atendimento|contato|comercial|sac|suporte|vendas)@/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Checks whether an enriched member belongs to the target account.
 * Matches if:
 * - company domain or email domain equals the account domain
 * - normalized company name contains or is contained in the account name
 * Discards members whose current company or domain is known and conflicts with the account.
 */
export function memberMatchesAccount(
  member: EnrichedMember,
  account: { name: string; domain: string | null },
): boolean {
  const accountDomain = account.domain ? normalizeDomain(account.domain) : null;

  if (member.companyDomain && accountDomain) {
    const memberDomain = normalizeDomain(member.companyDomain);
    if (memberDomain && memberDomain === accountDomain) return true;
  }

  if (member.email && accountDomain) {
    const at = member.email.lastIndexOf("@");
    if (at >= 0) {
      const emailDomain = normalizeDomain(member.email.slice(at + 1));
      if (emailDomain && emailDomain === accountDomain) return true;
    }
  }

  if (member.company) {
    const companyNorm = normalizeCompanyName(member.company);
    const accountNorm = normalizeCompanyName(account.name);
    if (companyNorm && accountNorm) {
      if (companyNorm.includes(accountNorm) || accountNorm.includes(companyNorm)) {
        return true;
      }
    }
    return false;
  }

  if (member.companyDomain && accountDomain) {
    return false;
  }

  if (member.email && accountDomain) {
    const at = member.email.lastIndexOf("@");
    if (at >= 0) {
      const emailDomain = normalizeDomain(member.email.slice(at + 1));
      if (emailDomain && emailDomain !== accountDomain) return false;
    }
  }

  return true;
}

function optionalText(value: unknown, max = 300): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** The same person however it is spelled: by profile, else by e-mail, else by name without accents. */
function personKey(person: { name: string; email?: string | null; linkedinUrl?: string | null }) {
  return (
    person.linkedinUrl?.toLowerCase().replace(/\/+$/, "") ||
    person.email?.toLowerCase() ||
    person.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  );
}

/** What a lookup that may fail adds: a failure is a miss, never a reason to lose the people already found. */
async function attempt<T>(lookup: () => Promise<T>): Promise<T | undefined> {
  try {
    return await lookup();
  } catch {
    return undefined;
  }
}

/**
 * Looks up the e-mail and the phone of people the account already has, such as the partners the public registry
 * listed, and fills them in: the profile is not bought again, so only the e-mail (1 credit) and the phone (2) that are
 * found are charged, each under its own key so a replayed call is not charged twice. A detail the person already has is
 * left as it is.
 */
async function completeContacts(
  input: Parameters<typeof findCommittee>[0],
  account: { id: string; name: string; domain: string | null },
  contactIds: string[],
  details: { wantEmail: boolean; wantPhone: boolean },
) {
  const rows = await input.prisma.targetContact.findMany({
    where: { id: { in: contactIds }, accountId: account.id, spaceId: input.context.spaceId },
    select: { id: true, name: true, role: true, email: true, phone: true, linkedinUrl: true },
  });
  // Only who is missing what was asked for is looked up.
  const todo = rows.filter(
    (row) => (details.wantEmail && !row.email) || (details.wantPhone && !row.phone),
  );
  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const provider = input.provider.scoped?.({ organizationId }) ?? input.provider;

  let domain = account.domain ?? undefined;
  let lookupCost = 0;
  if (!domain && account.name) {
    const company = await attempt(async () =>
      provider.company({ name: account.name }, (micros) => {
        lookupCost += micros;
      }),
    );
    domain = company?.domain ?? undefined;
  }

  const people: Array<{ name: string; email?: string; phone?: string; contactId: string }> = [];
  let creditsSpent = 0;
  let noCredits = false;
  let costRecorded = false;
  for (const [index, row] of todo.entries()) {
    if (noCredits) break;
    let cost = 0;
    const onCost = (micros: number) => {
      cost += micros;
    };
    const lookupBase = {
      ...(row.linkedinUrl ? { linkedinUrl: row.linkedinUrl } : {}),
      fullName: row.name,
      ...(domain ? { domain } : {}),
    };
    if (!row.linkedinUrl && !domain) continue;

    let email: string | undefined;
    let emailVerified = false;
    if (details.wantEmail && !row.email) {
      email = await attempt(async () => {
        const res = await provider.workEmail(lookupBase, onCost);
        emailVerified = res?.verified === true;
        return res?.email?.trim() || undefined;
      });
    }
    let phone: string | undefined;
    if (details.wantPhone && !row.phone) {
      phone = await attempt(async () => {
        const res = await provider.phone({ ...lookupBase, ...(email ? { email } : {}) }, onCost);
        return res?.trim() || undefined;
      });
    }

    // What was found is paid for first: a detail that could not be paid for is not kept.
    const pay = async (kind: "email" | "phone") => {
      const credits = COMMITTEE_MEMBER_CREDITS[kind];
      const spent = await input.credits.spend({
        organizationId,
        credits,
        action: "enrich.committee_member",
        spaceId: input.context.spaceId,
        userId: input.context.userId,
        botId: input.botId,
        runId: input.runId,
        source: `spend:${input.effectKey}:${index}:${kind}`,
      });
      if (!spent.ok) {
        noCredits = true;
        return false;
      }
      creditsSpent += credits;
      if (spent.entryId && !costRecorded) {
        costRecorded = true;
        await input.credits.recordCost(spent.entryId, BigInt(cost + lookupCost));
      }
      return true;
    };
    const paidEmail = email ? await pay("email") : false;
    const paidPhone = phone && !noCredits ? await pay("phone") : false;
    if (!paidEmail && !paidPhone) continue;

    const origin = (confidence: ContactDatumOrigin["confidence"]): ContactDatumOrigin => ({
      source: "platform_ai",
      confidence,
    });
    const recorded = await attempt(() =>
      addContactToAccount(input.prisma, {
        spaceId: input.context.spaceId,
        accountId: account.id,
        name: row.name,
        ...(paidEmail && email ? { email } : {}),
        ...(paidPhone && phone ? { phone } : {}),
        createdByBotId: input.botId,
        createdByUserId: input.context.userId,
        provenance: {
          ...(paidEmail && email ? { email: origin(emailVerified ? "verified" : "probable") } : {}),
          ...(paidPhone && phone ? { phone: origin("probable") } : {}),
        },
      }),
    );
    people.push({
      name: row.name,
      ...(paidEmail && email ? { email } : {}),
      ...(paidPhone && phone ? { phone } : {}),
      contactId: recorded?.id ?? row.id,
    });
  }

  return {
    people,
    found: people.length,
    notFound: todo.length - people.length,
    creditsSpent,
    ...(rows.length < contactIds.length
      ? { unknownContacts: contactIds.length - rows.length }
      : {}),
    ...(noCredits ? { noCredits: true } : {}),
    next: "The details found are already saved on those people. Tell the person in one sentence who now has an e-mail or a phone and who still has none.",
  };
}

/**
 * Finds the people of an account's buying committee with the operator's lookups: each is charged on its own, under
 * the tool call's key plus their place in the list, so a replayed call is not charged twice, and the charge is given
 * back for anyone who comes with neither an e-mail nor a phone. The people already in the account's committee are
 * left out. Nothing is recorded: the bot records the ones that fit with `contact_add`.
 */
export async function findCommittee(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact">;
  provider: EnrichmentProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  effectKey: string;
  args: Record<string, unknown>;
}) {
  const wanted = input.args.people === undefined ? DEFAULT_PEOPLE : Number(input.args.people);
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_PEOPLE) return { error: NO_PEOPLE };
  const account = await input.prisma.targetAccount.findFirst({
    where: {
      id: optionalText(input.args.accountId, 80) ?? "",
      spaceId: input.context.spaceId,
      archivedAt: null,
    },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
  });
  if (!account) return { error: "Account not found." };
  // The person may have switched the e-mail or the phone off for the platform's own search: only what is asked for is
  // looked up and paid for. Without `include`, both are.
  const include = Array.isArray(input.args.include)
    ? DETAILS.filter((detail) => (input.args.include as unknown[]).includes(detail))
    : [...DETAILS];
  const wantEmail = include.includes("email");
  const wantPhone = include.includes("phone");
  // People already in the account (the partners of the company, say) get their e-mail and phone looked up, instead of
  // new people being searched for.
  const contactIds = (Array.isArray(input.args.contactIds) ? input.args.contactIds : [])
    .map((id) => optionalText(id, 80))
    .filter((id): id is string => Boolean(id))
    .slice(0, MAX_PEOPLE);
  if (contactIds.length > 0) {
    return completeContacts(input, account, contactIds, { wantEmail, wantPhone });
  }
  const roles = (Array.isArray(input.args.roles) ? input.args.roles : [])
    .map((role) => optionalText(role, 80))
    .filter((role): role is string => Boolean(role))
    .slice(0, MAX_ROLES);

  const known = await input.prisma.targetContact.findMany({
    where: { accountId: account.id, spaceId: input.context.spaceId },
    select: { name: true, email: true, linkedinUrl: true },
  });
  const knownKeys = new Set(known.map(personKey));

  // The lookups run under the workspace's monthly cost ceiling when the provider can keep one.
  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const provider = input.provider.scoped?.({ organizationId }) ?? input.provider;

  let searchCost = 0;
  const candidatesResult = await findCommitteeCandidates({
    provider,
    account: { name: account.name, domain: account.domain, cnpj: account.legalIdentifier },
    roles,
    wanted,
    knownCount: known.length,
    onCost: (micros) => {
      searchCost += micros;
    },
  });

  if (candidatesResult.failure) {
    getLogger().warn("committee_find lookup failed", {
      kind: candidatesResult.failure,
    });
  }

  let discardedOtherCompany = 0;
  let discardedGeneric = 0;

  const validMembers = candidatesResult.members.filter((member) => {
    if (isGenericContactName(member.fullName)) {
      discardedGeneric += 1;
      return false;
    }
    if (!memberMatchesAccount(member, account)) {
      discardedOtherCompany += 1;
      return false;
    }
    return true;
  });

  const fresh = validMembers
    .filter((member) => !knownKeys.has(personKey({ ...member, name: member.fullName })))
    .slice(0, wanted);

  const people: Array<{
    name: string;
    title?: string;
    linkedinUrl?: string;
    email?: string;
    phone?: string;
    /** The contact the person was recorded as in the account, where they wait to be accepted into the committee. */
    contactId?: string;
  }> = [];
  let creditsSpent = 0;
  let noCredits = false;

  if (fresh.length > 0) {
    const BATCH_SIZE = 4;
    for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
      const batch = fresh.slice(i, i + BATCH_SIZE);
      const lookups = await Promise.all(
        batch.map(async (member, batchIdx) => {
          const index = i + batchIdx;
          let cost = index === 0 ? searchCost : 0;
          const onCost = (micros: number) => {
            cost += micros;
          };
          let domain = account.domain ?? member.companyDomain ?? undefined;
          if (!domain && account.name) {
            const comp = await attempt(async () =>
              provider.company({ name: account.name }, onCost),
            );
            if (comp?.domain) {
              domain = comp.domain;
            }
          }

          const lookupBase = {
            ...(member.linkedinUrl ? { linkedinUrl: member.linkedinUrl } : {}),
            fullName: member.fullName,
            ...(domain ? { domain } : {}),
          };
          const canAsk = Boolean(member.linkedinUrl || domain);

          let email = wantEmail ? member.email?.trim() || undefined : undefined;
          let emailVerified = false;
          if (wantEmail && !email && canAsk) {
            email = await attempt(async () => {
              const res = await provider.workEmail(lookupBase, onCost);
              emailVerified = res?.verified === true;
              return res?.email?.trim() || undefined;
            });
          }

          let phone = wantPhone ? member.phone?.trim() || undefined : undefined;
          if (wantPhone && !phone && canAsk) {
            phone = await attempt(async () => {
              const res = await provider.phone(
                { ...lookupBase, ...(email ? { email } : {}) },
                onCost,
              );
              return res?.trim() || undefined;
            });
          }

          return { member, index, email, emailVerified, phone, cost };
        }),
      );

      for (const item of lookups) {
        if (!item.member.linkedinUrl && !item.email && !item.phone) {
          continue;
        }

        const profileSpend = await input.credits.spend({
          organizationId,
          credits: COMMITTEE_MEMBER_CREDITS.profile,
          action: "enrich.committee_member",
          spaceId: input.context.spaceId,
          userId: input.context.userId,
          botId: input.botId,
          runId: input.runId,
          source: `spend:${input.effectKey}:${item.index}:profile`,
        });

        if (!profileSpend.ok) {
          noCredits = true;
          break;
        }
        creditsSpent += COMMITTEE_MEMBER_CREDITS.profile;
        if (profileSpend.entryId) {
          await input.credits.recordCost(profileSpend.entryId, BigInt(item.cost));
        }

        let paidEmail = false;
        if (item.email) {
          const emailSpend = await input.credits.spend({
            organizationId,
            credits: COMMITTEE_MEMBER_CREDITS.email,
            action: "enrich.committee_member",
            spaceId: input.context.spaceId,
            userId: input.context.userId,
            botId: input.botId,
            runId: input.runId,
            source: `spend:${input.effectKey}:${item.index}:email`,
          });
          if (!emailSpend.ok) {
            noCredits = true;
          } else {
            paidEmail = true;
            creditsSpent += COMMITTEE_MEMBER_CREDITS.email;
          }
        }

        let paidPhone = false;
        if (!noCredits && item.phone) {
          const phoneSpend = await input.credits.spend({
            organizationId,
            credits: COMMITTEE_MEMBER_CREDITS.phone,
            action: "enrich.committee_member",
            spaceId: input.context.spaceId,
            userId: input.context.userId,
            botId: input.botId,
            runId: input.runId,
            source: `spend:${input.effectKey}:${item.index}:phone`,
          });
          if (!phoneSpend.ok) {
            noCredits = true;
          } else {
            paidPhone = true;
            creditsSpent += COMMITTEE_MEMBER_CREDITS.phone;
          }
        }

        const email = paidEmail ? item.email : undefined;
        const phone = paidPhone ? item.phone : undefined;
        // The people found are recorded here, not left for the model to remember to add: what was paid for is kept,
        // with where each detail came from and how sure it is, and waits for a person to accept it into the committee.
        const origin = (confidence: ContactDatumOrigin["confidence"]): ContactDatumOrigin => ({
          source: "platform_ai",
          confidence,
        });
        const recorded = await attempt(() =>
          addContactToAccount(input.prisma, {
            spaceId: input.context.spaceId,
            accountId: account.id,
            name: item.member.fullName,
            ...(item.member.title ? { role: item.member.title } : {}),
            ...(email ? { email } : {}),
            ...(phone ? { phone } : {}),
            ...(item.member.linkedinUrl ? { linkedinUrl: item.member.linkedinUrl } : {}),
            committeeStatus: "suggested",
            createdByBotId: input.botId,
            createdByUserId: input.context.userId,
            provenance: {
              ...(email ? { email: origin(item.emailVerified ? "verified" : "probable") } : {}),
              ...(phone ? { phone: origin("probable") } : {}),
              ...(item.member.linkedinUrl ? { linkedinUrl: origin("probable") } : {}),
            },
          }),
        );
        people.push({
          name: item.member.fullName,
          ...(item.member.title ? { title: item.member.title } : {}),
          ...(item.member.linkedinUrl ? { linkedinUrl: item.member.linkedinUrl } : {}),
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          ...(recorded ? { contactId: recorded.id } : {}),
        });

        if (noCredits) {
          break;
        }
      }

      if (noCredits) {
        break;
      }
    }
  }

  if (people.length === 0) {
    const targetSite = account.domain || account.name;
    // After the platform's own lookup, the company's own pages are the next place to look: its website and public
    // pages, never connected apps person by person.
    const webFallback = `Then, from the company's own website and public pages (${targetSite}), using web_fetch or web_search, you may look for its directors or leadership and record only the people those pages actually name with contact_add.`;
    const fallbackGuidance = `No decision-makers matched in the structured database. ${webFallback}`;
    if (candidatesResult.failure === "limit_reached") {
      return {
        error: enrichmentBotError("limit_reached"),
        stop: true,
        reason: "out_of_balance",
        guidance: `Tell the person, in natural language, that the monthly limit for the product's own data lookups was reached, that it renews on the 1st of next month, and that nothing was charged. Do not name any supplier. ${webFallback}`,
      };
    }
    if (candidatesResult.failure === "out_of_balance") {
      return {
        error: enrichmentBotError("out_of_balance"),
        stop: true,
        reason: "out_of_balance",
        guidance: `Tell the person, in natural language, that the people search is paused on our side for now, that nothing was charged, and that it will work again once it is back. Do not try connected apps person by person to compensate, and do not name any supplier. ${webFallback}`,
      };
    }
    if (candidatesResult.failure === "not_configured") {
      return {
        error: enrichmentBotError("not_configured"),
        stop: true,
        reason: "not_configured",
        guidance: `Tell the person the people search is not set up yet. Do not try connected apps person by person to compensate, and do not name any supplier. ${webFallback}`,
      };
    }
    return {
      people: [],
      found: 0,
      notFound: wanted,
      discardedOtherCompany,
      discardedGeneric,
      reason: "no_match",
      creditsSpent: 0,
      fallbackGuidance,
      ...(candidatesResult.companyLinkedinUrl
        ? { companyLinkedinUrl: candidatesResult.companyLinkedinUrl }
        : {}),
      ...(candidatesResult.source && candidatesResult.source !== "none"
        ? { source: candidatesResult.source }
        : {}),
      ...(noCredits ? { noCredits: true } : {}),
    };
  }

  return {
    people,
    found: people.length,
    notFound: wanted - people.length,
    discardedOtherCompany,
    discardedGeneric,
    creditsSpent,
    ...(candidatesResult.companyLinkedinUrl
      ? { companyLinkedinUrl: candidatesResult.companyLinkedinUrl }
      : {}),
    ...(candidatesResult.source && candidatesResult.source !== "none"
      ? { source: candidatesResult.source }
      : {}),
    ...(noCredits ? { noCredits: true } : {}),
  };
}
