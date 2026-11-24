import {
  brlToCostMicros,
  COMPANY_PHONE_COST_BRL,
  COMPANY_PHONE_CREDITS,
  COMPANY_PHONES_MAX,
  normalizeCnpj,
} from "@althius/contracts";
import { PAID_CHECK_COOLDOWN_DAYS } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  addContactHandle,
  addContactToAccount,
  recentSignalCheck,
  recordSignalCheck,
} from "@althius/db";
import {
  CEILING_MESSAGE,
  EnrichmentCallError,
  enrichmentBotError,
  enrichmentFailureKind,
} from "./enrichment.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { kipflowCall } from "./kipflow-client.js";
import { NOT_SET_UP } from "./not-set-up.js";
import { holdFor } from "./provider-hold.js";

/** How many times one run may ask for company phones: each phone is billed, so a run that loses its way is stopped. */
export const COMPANY_PHONE_LOOKUPS_PER_RUN = 3;

const NO_CREDITS =
  "Not enough credits left. The monthly credits renew on the 1st, or an admin can add a top-up.";

const KINDS = { mobile: "MOVEL", landline: "FIXO" } as const;

type Row = Record<string, unknown>;
const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** A phone of a company, as the company data lists it. */
export type CompanyPhone = {
  number: string;
  kind: "mobile" | "landline";
  whatsapp: boolean;
  /** The service's grade of how likely the number is right, A the best and D the worst. */
  quality?: string;
};

/** The company's phones of an answer, the company's own (not its accountant's), the best first. */
export function companyPhonesOf(data: unknown): CompanyPhone[] {
  const list = record(data)?.phones;
  const phones = (Array.isArray(list) ? list : []).flatMap((item): CompanyPhone[] => {
    const phone = record(item);
    const number = text(phone?.number)?.replace(/[^\d+]/g, "");
    if (!phone || !number) return [];
    // The service may hand over the accountant's numbers when asked; they are not the company's.
    if (text(phone.owner_type)?.toUpperCase() === "CONTADOR") return [];
    const quality = text(phone.quality_grade)?.toUpperCase();
    return [
      {
        number,
        kind: text(phone.type)?.toUpperCase() === "MOVEL" ? "mobile" : "landline",
        whatsapp: phone.whatsapp === true,
        ...(quality ? { quality } : {}),
      },
    ];
  });
  return phones.sort(
    (a, b) =>
      Number(b.whatsapp) - Number(a.whatsapp) ||
      (a.quality ?? "Z").localeCompare(b.quality ?? "Z") ||
      Number(a.kind === "landline") - Number(b.kind === "landline"),
  );
}

const labelOf = (phone: CompanyPhone) =>
  `${phone.kind === "mobile" ? "Celular" : "Fixo"}${phone.whatsapp ? " (WhatsApp)" : ""}`;

/** How many times this run has asked for company phones, this call included. Without the log, only this call counts. */
async function lookupsInRun(input: {
  prisma: Partial<Pick<PrismaClient, "externalEffect">>;
  runId: string;
}): Promise<number> {
  const { externalEffect } = input.prisma;
  if (!externalEffect) return 1;
  const asked = await externalEffect
    .count({ where: { runId: input.runId, kind: "company_phones" } })
    .catch(() => 1);
  return Math.max(1, asked);
}

/**
 * Looks up the company's own phones, by its CNPJ, in the platform's Brazilian company data, and records them on the
 * account as its company contact ("Atendimento — name"), the first as its phone and the others as more phones, with their
 * kind and whether they take WhatsApp. It is only for when the person asks: each phone found is billed (`COMPANY_PHONE_CREDITS`
 * credits, what the service charges rounded up), a lookup that finds none is given back, a company is not looked up again
 * for the same kind within a month, and a run makes only a few. The phone of the registry, which every company with a CNPJ
 * has for free, is not this.
 */
export async function companyPhones(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetContact" | "targetContactHandle"> &
    Partial<Pick<PrismaClient, "signalCheck" | "externalEffect">>;
  token: () => Promise<string | undefined>;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  effectKey: string;
  args: Record<string, unknown>;
  fetcher?: typeof fetch;
}) {
  const asked = input.args.count === undefined ? 1 : Number(input.args.count);
  if (!Number.isInteger(asked) || asked < 1 || asked > COMPANY_PHONES_MAX) {
    return { error: `count is a whole number from 1 to ${COMPANY_PHONES_MAX}.` };
  }
  const type =
    input.args.type === "mobile" || input.args.type === "landline" ? input.args.type : undefined;
  const account = await input.prisma.targetAccount.findFirst({
    where: {
      id: text(input.args.accountId) ?? "",
      spaceId: input.context.spaceId,
      archivedAt: null,
    },
    select: { id: true, name: true, legalIdentifier: true },
  });
  if (!account) return { error: "Account not found." };
  const cnpj = account.legalIdentifier ? normalizeCnpj(account.legalIdentifier) : null;
  if (!cnpj) {
    return {
      phones: [],
      reason: "no_cnpj",
      guidance:
        "This lookup is by CNPJ and the account has none yet. If a public registry match leaves no doubt, save the CNPJ with account_update and ask again; otherwise say the lookup needs it. Do not guess a CNPJ.",
    };
  }
  if ((await lookupsInRun(input)) > COMPANY_PHONE_LOOKUPS_PER_RUN) {
    return {
      error: `The limit of ${COMPANY_PHONE_LOOKUPS_PER_RUN} company phone lookups in one answer was reached.`,
      stop: true,
    };
  }
  const token = await input.token();
  if (!token) return { error: "Lookup is not set up.", ...NOT_SET_UP };

  const sourceId = `phones:${type ?? "any"}`;
  const { signalCheck } = input.prisma;
  const recent = signalCheck
    ? await recentSignalCheck(
        { signalCheck },
        {
          spaceId: input.context.spaceId,
          cnpj,
          sourceId,
          days: PAID_CHECK_COOLDOWN_DAYS,
        },
      ).catch(() => null)
    : null;
  if (recent) {
    return {
      phones: [],
      alreadyLookedUp: recent.checkedAt.toISOString().slice(0, 10),
      guidance: `The company's phones were looked up on ${recent.checkedAt.toISOString().slice(0, 10)}${
        recent.found > 0 ? " and are on the account's company contact" : " and none was found"
      }; they are not paid for again within ${PAID_CHECK_COOLDOWN_DAYS} days.`,
    };
  }

  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const room = await holdFor(
    input.credits.holdProviderCost,
    organizationId,
    "kipflow",
    brlToCostMicros(asked * COMPANY_PHONE_COST_BRL),
  );
  if (room === null) return { error: CEILING_MESSAGE, stop: true };
  const hold = await input.credits.spend({
    organizationId,
    credits: asked * COMPANY_PHONE_CREDITS,
    action: "company.phones",
    spaceId: input.context.spaceId,
    userId: input.context.userId,
    botId: input.botId,
    runId: input.runId,
    source: `spend:${input.effectKey}:phones`,
  });
  if (!hold.ok) {
    await room?.settle(0).catch(() => undefined);
    return { error: NO_CREDITS };
  }

  let micros = 0;
  let phones: CompanyPhone[];
  try {
    const data = await kipflowCall({
      token,
      path: `/v2/contacts/companies/${cnpj}/phones`,
      query: { size: asked, ...(type ? { type: KINDS[type] } : {}) },
      referenceBrl: asked * COMPANY_PHONE_COST_BRL,
      onCost: (cost) => {
        micros += cost;
      },
      ...(input.fetcher ? { fetcher: input.fetcher } : {}),
    });
    phones = data === null ? [] : companyPhonesOf(data).slice(0, asked);
  } catch (error) {
    await room?.settle(micros).catch(() => undefined);
    if (hold.entryId) await input.credits.refund(hold.entryId);
    return {
      error: enrichmentBotError(enrichmentFailureKind(error)),
      ...(error instanceof EnrichmentCallError &&
      (error.kind === "out_of_balance" || error.kind === "limit_reached")
        ? { stop: true }
        : {}),
    };
  }

  await room?.settle(micros).catch(() => undefined);
  // Only the phones found are charged: the hold is given back and what was found is charged on its own.
  let entryId = hold.entryId;
  if (hold.entryId && phones.length !== asked) {
    await input.credits.refund(hold.entryId);
    entryId = null;
    if (phones.length > 0) {
      const settled = await input.credits.spend({
        organizationId,
        credits: phones.length * COMPANY_PHONE_CREDITS,
        action: "company.phones",
        spaceId: input.context.spaceId,
        userId: input.context.userId,
        botId: input.botId,
        runId: input.runId,
        source: `spend:${input.effectKey}:phones:settled`,
      });
      entryId = settled.ok ? settled.entryId : null;
    }
  }
  if (entryId) await input.credits.recordCost(entryId, BigInt(micros));
  if (!room && micros > 0) {
    await input.credits
      .recordProviderCost?.({
        organizationId,
        provider: "kipflow",
        costMicros: micros,
        source: `phones:${input.effectKey}`,
      })
      .catch(() => undefined);
  }
  if (signalCheck) {
    await recordSignalCheck(
      { signalCheck },
      { spaceId: input.context.spaceId, cnpj, sourceId, found: phones.length },
    ).catch(() => undefined);
  }
  if (phones.length === 0) {
    return {
      phones: [],
      creditsSpent: 0,
      guidance:
        "No phone was found for the company in the data it was looked up in. Nothing was charged.",
    };
  }

  // The company's own contact holds them: its phone is the best one, the others are its other phones.
  const contact = await addContactToAccount(input.prisma, {
    spaceId: input.context.spaceId,
    accountId: account.id,
    name: `Atendimento — ${account.name}`.slice(0, 200),
    role: "Contato comercial",
    phone: phones[0]?.number,
    provenance: { phone: { source: "platform_ai", confidence: "probable" } },
    createdByBotId: input.botId,
    createdByUserId: input.context.userId,
  });
  for (const phone of phones) {
    await addContactHandle(input.prisma, input.context.spaceId, {
      contactId: contact.id,
      kind: "phone",
      value: phone.number,
      label: labelOf(phone),
    }).catch(() => undefined);
  }
  return {
    account: { id: account.id, name: account.name },
    phones,
    creditsSpent: entryId ? phones.length * COMPANY_PHONE_CREDITS : 0,
    recordedOn: { contactId: contact.id, name: contact.name },
    next: "The phones are the company's, recorded on its company contact: say how many were found, the kind of each and which take WhatsApp, and that they are not a person's. Do not give a grade as a promise: A is the likeliest to be right.",
  };
}
