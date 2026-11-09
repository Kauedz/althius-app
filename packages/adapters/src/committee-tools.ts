import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import type { EnrichedMember, EnrichmentProvider } from "./enrichment.js";
import { EnrichmentCallError, enrichmentBotError, enrichmentFailureKind } from "./enrichment.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";

const NO_PEOPLE = "people is a number from 1 to 10.";
const DEFAULT_PEOPLE = 3;
const MAX_PEOPLE = 10;
const MAX_ROLES = 5;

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
    select: { id: true, name: true, domain: true },
  });
  if (!account) return { error: "Account not found." };
  const roles = (Array.isArray(input.args.roles) ? input.args.roles : [])
    .map((role) => optionalText(role, 80))
    .filter((role): role is string => Boolean(role))
    .slice(0, MAX_ROLES);

  const known = await input.prisma.targetContact.findMany({
    where: { accountId: account.id, spaceId: input.context.spaceId },
    select: { name: true, email: true, linkedinUrl: true },
  });
  const knownKeys = new Set(known.map(personKey));

  let searchCost = 0;
  let found: EnrichedMember[];
  try {
    found = await input.provider.people(
      {
        ...(account.domain ? { domain: account.domain } : {}),
        company: account.name,
        roles,
        // The people already in the committee come back too, so ask for as many more.
        limit: wanted + known.length,
      },
      (micros) => {
        searchCost += micros;
      },
    );
  } catch (error) {
    const kind = enrichmentFailureKind(error);
    getLogger().warn("committee_find lookup failed", {
      kind,
      status: error instanceof EnrichmentCallError ? error.status : undefined,
    });
    return {
      error: enrichmentBotError(kind),
      stop: true,
      guidance:
        kind === "not_configured"
          ? "Tell the person the people search is not set up yet. Do not try connected apps person by person to compensate, and do not name any supplier."
          : "Tell the person the people search is unavailable right now. Do not try connected apps person by person to compensate, and do not name any supplier.",
    };
  }
  const fresh = found
    .filter((member) => !knownKeys.has(personKey({ ...member, name: member.fullName })))
    .slice(0, wanted);

  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const price = PLATFORM_ACTION_CREDITS["enrich.committee_member"];
  const people: Array<{
    name: string;
    title?: string;
    linkedinUrl?: string;
    email?: string;
    phone?: string;
  }> = [];
  let creditsSpent = 0;
  let noCredits = false;
  for (const [index, member] of fresh.entries()) {
    const spent = await input.credits.spend({
      organizationId,
      credits: price,
      action: "enrich.committee_member",
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `spend:${input.effectKey}:${index}`,
    });
    if (!spent.ok) {
      noCredits = true;
      break;
    }
    let cost = index === 0 ? searchCost : 0;
    const onCost = (micros: number) => {
      cost += micros;
    };
    const domain = account.domain ?? undefined;
    const lookupBase = {
      ...(member.linkedinUrl ? { linkedinUrl: member.linkedinUrl } : {}),
      fullName: member.fullName,
      ...(domain ? { domain } : {}),
    };
    const canAsk = Boolean(member.linkedinUrl || domain);
    const email =
      member.email ??
      (canAsk
        ? (await attempt(() => input.provider.workEmail(lookupBase, onCost)))?.email
        : undefined);
    const phone =
      member.phone ??
      (canAsk
        ? ((await attempt(() =>
            input.provider.phone({ ...lookupBase, ...(email ? { email } : {}) }, onCost),
          )) ?? undefined)
        : undefined);
    if (spent.entryId) {
      await input.credits.recordCost(spent.entryId, BigInt(cost));
      if (!email && !phone) await input.credits.refund(spent.entryId);
    }
    if (!email && !phone) continue;
    creditsSpent += price;
    people.push({
      name: member.fullName,
      ...(member.title ? { title: member.title } : {}),
      ...(member.linkedinUrl ? { linkedinUrl: member.linkedinUrl } : {}),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
    });
  }
  return {
    people,
    notFound: wanted - people.length,
    creditsSpent,
    ...(noCredits ? { noCredits: true } : {}),
  };
}
