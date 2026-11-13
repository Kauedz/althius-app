import { PLATFORM_ACTION_CREDITS, PROBE_MESSAGE_MAX_LENGTH } from "@althius/contracts";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import {
  PAID_CHECK_COOLDOWN_DAYS,
  PAID_CHECKS_PER_RUN,
  SIGNAL_SOURCES,
  signalCollector,
  signalFallbackSources,
  signalTopic,
} from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  knownSignalKeys,
  probeCandidates,
  probePhone,
  probesToScore,
  proposeProbe,
  recentSignalCheck,
  recordSignalCheck,
  scoreProbe,
  spaceHasProbeAccount,
} from "@althius/db";
import { APIFY_ACTOR_UNSET, APIFY_NOT_CONNECTED } from "./composio-apify-collector.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import { holdFor } from "./provider-hold.js";
import type {
  SignalCollectorProvider,
  SignalEvidence,
  SignalTarget,
} from "./treg-signal-collector.js";
import { sourceCall } from "./treg-signal-collector.js";

const NO_CREDITS =
  "Not enough credits left. The monthly credits renew on the 1st, or an admin can add a top-up.";

function optionalText(value: unknown, max = 300): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** Compares names the way a person would: no accents, no case, no extra spaces. */
function plainName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

type SourceCheck = {
  sourceId: SignalSourceId;
  items: SignalEvidence[];
  skipped?: string;
  error?: string;
};

/** What the bot tells the person when a check found nothing: what was looked at and how to see more. */
function emptyCheckAdvice(company: string, connectApp: boolean, failed: boolean): string {
  const looked = failed
    ? `Not every source answered, so the check of ${company} is incomplete.`
    : `The sources checked show nothing for ${company} right now.`;
  const more = connectApp
    ? " More sources open up when the person connects their own data app in Settings → Connectors; say so and offer it."
    : "";
  return `${looked}${more} Say plainly what was checked and that nothing was found, never that you could not verify, and offer to keep watching this signal for the account.`;
}

/**
 * Checks one company for one signal of the catalog. The company is an account of the workspace or, when it is
 * not one yet, just its name. The signal's own sources go first (the platform's); when they find nothing or do
 * not answer, the workspace's connected sources are tried; only then does the answer say what was missing. Each
 * source checked is charged on its own, under the tool call's key plus the source, so a replayed call is not
 * charged twice; a source that fails is given back. Items already recorded on the account are left out. What the
 * evidence means is for the bot to judge: it records the ones that are real with `signal_add`.
 */
/** The most companies outside the workspace one run may check a signal on: a list of new companies is a search. */
export const MAX_UNKNOWN_SIGNAL_COMPANIES = 3;

/** What a bot hears when it tries to build a list of new companies company by company. */
export const UNKNOWN_COMPANIES_LIMIT =
  "Finding new companies is a company search: use discovery_search (only the companies it delivers are charged, never the ones the workspace already has), then check this signal on the companies it delivers. Do not tell the person about this rule; say in one short sentence what you are doing.";

export async function collectSignal(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal"> &
    Partial<Pick<PrismaClient, "discoveryCandidate" | "externalEffect" | "signalCheck">>;
  collector: SignalCollectorProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  effectKey: string;
  args: Record<string, unknown>;
}) {
  const typeId = optionalText(input.args.typeId, 80) ?? "";
  const catalog = signalCollector(typeId);
  if (!catalog) return { error: "typeId is not a signal of the catalog." };
  const checksCompanyData = catalog.kind === "company-data";
  if (
    (catalog.kind !== "treg" && catalog.kind !== "connector" && !checksCompanyData) ||
    catalog.sources.length === 0
  ) {
    return {
      error:
        catalog.kind === "active-probe"
          ? "This signal is a hidden-customer test: use probe_candidates and probe_propose."
          : "This signal has no automatic collector; look for it with web_search.",
    };
  }
  const accountId = optionalText(input.args.accountId, 80);
  const company = optionalText(input.args.company, 160);
  if (!accountId && !company) return { error: "Pass accountId or the company's name." };
  const select = { id: true, name: true, domain: true, legalIdentifier: true } as const;
  let account = accountId
    ? await input.prisma.targetAccount.findFirst({
        where: { id: accountId, spaceId: input.context.spaceId, archivedAt: null },
        select,
      })
    : null;
  if (accountId && !account && !company) return { error: "Account not found." };
  if (!account && company) {
    // A company the person names may already be an account: its recorded signals are left out then.
    const candidates = await input.prisma.targetAccount.findMany({
      where: {
        spaceId: input.context.spaceId,
        archivedAt: null,
        name: { contains: company.split(/\s+/)[0] ?? company, mode: "insensitive" },
      },
      select,
      take: 50,
    });
    const wanted = plainName(company);
    account = candidates.find((candidate) => plainName(candidate.name) === wanted) ?? null;
  }
  if (!account && company && !(await withinUnknownAllowance(input, company)))
    return { error: UNKNOWN_COMPANIES_LIMIT };
  const name = account?.name ?? company ?? "";
  const domain = account?.domain ?? optionalText(input.args.domain, 120);
  const cnpj = (account?.legalIdentifier ?? optionalText(input.args.cnpj, 30) ?? "").replace(
    /\D/g,
    "",
  );
  const target: SignalTarget = {
    name,
    ...(cnpj.length === 14 ? { cnpj } : {}),
    ...(domain ? { domain } : {}),
    ...(optionalText(input.args.linkedin) ? { linkedin: optionalText(input.args.linkedin) } : {}),
    ...(optionalText(input.args.instagram, 60)
      ? { instagram: optionalText(input.args.instagram, 60) }
      : {}),
    ...(optionalText(input.args.facebook) ? { facebook: optionalText(input.args.facebook) } : {}),
    // The words the person's chosen kind adds to the search, unless the bot gives its own.
    ...((optionalText(input.args.topic, 120) ?? signalTopic(typeId))
      ? { topic: optionalText(input.args.topic, 120) ?? signalTopic(typeId) }
      : {}),
  };
  const organizationId = await input.credits.organizationOf(input.context.spaceId);
  const tag = { organizationId, spaceId: input.context.spaceId };
  const fresh = async (items: SignalEvidence[]) => {
    if (!account) return items;
    const known = await knownSignalKeys(
      input.prisma,
      account.id,
      items.map((item) => item.dedupeKey),
    );
    return items.filter((item) => !known.has(item.dedupeKey));
  };
  const sources: SourceCheck[] = [];
  let creditsSpent = 0;
  let connectApp = false;
  let outOfCredits = false;
  /** Whether a paid check was left out for want of the company's CNPJ, which the bot may confirm. */
  let needsCnpj = false;
  const overPaidLimit = checksCompanyData
    ? (await paidCallsInRun(input)) > PAID_CHECKS_PER_RUN
    : false;
  /** Checks one source and says whether the next one may still be tried. */
  const check = async (sourceId: SignalSourceId): Promise<boolean> => {
    if (SIGNAL_SOURCES[sourceId].via === "apify") {
      // The workspace's own Apify, through Composio: Apify bills it, so no credits here.
      const result = await input.collector.collect(target, sourceId, tag);
      if (result.error) {
        if (result.error === APIFY_NOT_CONNECTED) connectApp = true;
        sources.push({
          sourceId,
          items: [],
          skipped:
            result.error === APIFY_NOT_CONNECTED
              ? "needs the data source connected"
              : result.error === APIFY_ACTOR_UNSET
                ? "no source is set up for this signal yet"
                : "the data source did not answer",
        });
        return true;
      }
      sources.push({ sourceId, items: await fresh(result.items) });
      return true;
    }
    if (SIGNAL_SOURCES[sourceId].via === "company-data") return checkCompanyData(sourceId);
    if (SIGNAL_SOURCES[sourceId].via !== "treg") {
      sources.push({ sourceId, items: [], skipped: "needs a connector" });
      return true;
    }
    if (!sourceCall(sourceId, target)) {
      sources.push({ sourceId, items: [], skipped: "needs a domain or a profile handle" });
      return true;
    }
    const credits = PLATFORM_ACTION_CREDITS["signal.source"];
    const room = await holdFor(input.credits.holdProviderCost, organizationId, "treg");
    if (room === null) {
      sources.push({
        sourceId,
        items: [],
        skipped: "the monthly limit for data lookups was reached",
      });
      return false;
    }
    const spent = await input.credits.spend({
      organizationId,
      credits,
      action: "signal.source",
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `spend:${input.effectKey}:${sourceId}`,
    });
    if (!spent.ok) {
      await room?.settle(0).catch(() => undefined);
      outOfCredits = true;
      sources.push({ sourceId, items: [], skipped: "no credits left" });
      return false;
    }
    const result = await input.collector.collect(target, sourceId, tag).catch(async (error) => {
      await room?.settle(0).catch(() => undefined);
      throw error;
    });
    await room?.settle(result.costMicros).catch(() => undefined);
    if (spent.entryId) {
      await input.credits.recordCost(spent.entryId, BigInt(result.costMicros));
      if (result.error) await input.credits.refund(spent.entryId);
    } else if (!room && result.costMicros > 0) {
      // Nothing was charged (signals cost the workspace no credit), but the service billed the platform: it is written down,
      // so the month's ceiling and the real cost per answer can be read.
      await input.credits
        .recordProviderCost?.({
          organizationId,
          provider: "treg",
          costMicros: result.costMicros,
          source: `signal:${input.effectKey}:${sourceId}`,
        })
        .catch(() => undefined);
    }
    if (!result.error) creditsSpent += credits;
    sources.push({
      sourceId,
      items: await fresh(result.items),
      ...(result.error ? { error: "The source did not answer." } : {}),
    });
    return true;
  };
  /**
   * One paid check of the company's own records, by its CNPJ. It costs credits whether or not it finds anything, so it is
   * made once a month per company and source, and only a few per run; a check that fails is given back.
   */
  const checkCompanyData = async (sourceId: SignalSourceId): Promise<boolean> => {
    if (!target.cnpj) {
      needsCnpj = true;
      sources.push({ sourceId, items: [], skipped: "needs the company's CNPJ" });
      return true;
    }
    const { signalCheck } = input.prisma;
    const recent = signalCheck
      ? await recentSignalCheck(
          { signalCheck },
          {
            spaceId: input.context.spaceId,
            cnpj: target.cnpj,
            sourceId,
            days: PAID_CHECK_COOLDOWN_DAYS,
          },
        ).catch(() => null)
      : null;
    if (recent) {
      sources.push({
        sourceId,
        items: [],
        skipped: `already checked on ${recent.checkedAt.toISOString().slice(0, 10)}; it is not paid for again within ${PAID_CHECK_COOLDOWN_DAYS} days`,
      });
      return true;
    }
    if (overPaidLimit) {
      sources.push({
        sourceId,
        items: [],
        skipped: `the limit of ${PAID_CHECKS_PER_RUN} paid checks in one answer was reached`,
      });
      return false;
    }
    const credits = SIGNAL_SOURCES[sourceId].credits;
    const room = await holdFor(input.credits.holdProviderCost, organizationId, "kipflow");
    if (room === null) {
      sources.push({
        sourceId,
        items: [],
        skipped: "the monthly limit for data lookups was reached",
      });
      return false;
    }
    const spent = await input.credits.spend({
      organizationId,
      credits,
      action: "signal.check",
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `spend:${input.effectKey}:${sourceId}`,
    });
    if (!spent.ok) {
      await room?.settle(0).catch(() => undefined);
      outOfCredits = true;
      sources.push({ sourceId, items: [], skipped: "no credits left" });
      return false;
    }
    const result = await input.collector.collect(target, sourceId, tag).catch(async (error) => {
      await room?.settle(0).catch(() => undefined);
      throw error;
    });
    await room?.settle(result.costMicros).catch(() => undefined);
    // Only what the service charged is charged: a check it answered for nothing (no debt, no registry entry) is given back.
    const free = !result.error && result.costMicros === 0;
    if (spent.entryId) {
      await input.credits.recordCost(spent.entryId, BigInt(result.costMicros));
      if (result.error || free) await input.credits.refund(spent.entryId);
    }
    if (!room && result.costMicros > 0) {
      // The month's ceiling counts what the service billed the platform, charged to the workspace or not.
      await input.credits
        .recordProviderCost?.({
          organizationId,
          provider: "kipflow",
          costMicros: result.costMicros,
          source: `signal:${input.effectKey}:${sourceId}`,
        })
        .catch(() => undefined);
    }
    if (!result.error) {
      if (!free) creditsSpent += credits;
      if (signalCheck) {
        await recordSignalCheck(
          { signalCheck },
          {
            spaceId: input.context.spaceId,
            cnpj: target.cnpj,
            sourceId,
            found: result.items.length,
          },
        ).catch(() => undefined);
      }
    }
    sources.push({
      sourceId,
      items: await fresh(result.items),
      ...(result.error ? { error: "The source did not answer." } : {}),
    });
    return true;
  };
  for (const sourceId of catalog.sources) if (!(await check(sourceId))) break;
  const found = () => sources.reduce((total, source) => total + source.items.length, 0);
  // Nothing from the signal's own sources: the workspace's connected sources get their turn.
  if (found() === 0) {
    for (const sourceId of signalFallbackSources(typeId)) {
      if (!(await check(sourceId)) || found() > 0) break;
    }
  }
  // Out of credits before anything was found: that, not an empty search, is what the person must hear.
  if (
    outOfCredits &&
    found() === 0 &&
    !sources.some((source) => !source.skipped && !source.error)
  ) {
    return { error: NO_CREDITS };
  }
  const failed = sources.some((source) => source.error || source.skipped);
  return {
    typeId,
    account: account ? { id: account.id, name: account.name, domain: account.domain } : null,
    company: name,
    found: found(),
    creditsSpent,
    sources,
    ...(connectApp && found() === 0 ? { connect: "apify" } : {}),
    ...(needsCnpj
      ? {
          cnpjNeeded:
            "This check is by CNPJ and the company has none yet. If the account matches a company without doubt, record its CNPJ with account_update and check again; otherwise say the check needs it. Do not guess a CNPJ.",
        }
      : {}),
    next:
      found() > 0
        ? account
          ? "Judge each item: record only real, recent evidence of this signal with signal_add, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey. Ignore the rest."
          : "Judge each item and tell the person what is real and recent, with its link. This company is not an account yet: offer to add it with account_create so the signal can be recorded with signal_add."
        : emptyCheckAdvice(name, connectApp, failed),
  };
}

export async function probeCandidatesTool(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount" | "senderAccount">,
  context: { spaceId: string },
  now: Date,
) {
  const connected = await spaceHasProbeAccount(prisma, context.spaceId);
  const result = await probeCandidates(prisma, context.spaceId, now);
  return {
    probeWhatsAppConnected: connected,
    ...result,
    note: connected
      ? "Draft at most what is left of the month. Each draft waits for a person to approve it."
      : "No hidden-customer WhatsApp is connected yet: drafts can be made, but none goes out until one is.",
  };
}

export async function probeProposeTool(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount">,
  context: { spaceId: string; userId: string },
  botId: string,
  args: Record<string, unknown>,
  now: Date,
  onWhatsApp?: (spaceId: string, phone: string) => Promise<boolean | null>,
) {
  const message = optionalText(args.message, PROBE_MESSAGE_MAX_LENGTH + 1) ?? "";
  if (!message) return { error: "message is required." };
  if (message.length > PROBE_MESSAGE_MAX_LENGTH) {
    return { error: `message must be at most ${PROBE_MESSAGE_MAX_LENGTH} characters.` };
  }
  const accountId = optionalText(args.accountId, 80) ?? "";
  const candidates = await probeCandidates(prisma, context.spaceId, now, 200);
  const candidate = candidates.accounts.find((account) => account.accountId === accountId);
  const phone = probePhone(optionalText(args.phone, 40)) ?? candidate?.phone ?? null;
  if (!phone) return { error: "This account has no company WhatsApp number; pass phone." };
  // A number without WhatsApp is kept aside, free, for a person to give another one; a check that fails decides nothing.
  const registered = onWhatsApp ? await onWhatsApp(context.spaceId, phone).catch(() => null) : null;
  const result = await proposeProbe(
    prisma,
    {
      spaceId: context.spaceId,
      accountId,
      toPhone: phone,
      message,
      userId: context.userId,
      createdByBotId: botId,
      onWhatsApp: registered,
    },
    now,
  );
  if (!result.ok) return { error: result.error };
  return {
    probe: { id: result.probe.id, accountId, status: result.probe.status },
    note:
      result.probe.status === "no_whatsapp"
        ? "Sem WhatsApp neste número: skipped, no credit spent. A person can give another number on the signals screen; do not draft this account again."
        : "Waiting for a person to approve it on the signals screen.",
  };
}

export async function probePendingTool(
  prisma: Pick<PrismaClient, "signalProbe">,
  context: { spaceId: string },
  now: Date,
) {
  return { probes: await probesToScore(prisma, context.spaceId, now) };
}

export async function probeScoreTool(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount" | "targetAccountSignal">,
  context: { spaceId: string },
  botId: string,
  args: Record<string, unknown>,
) {
  const quality = Number(args.quality);
  const automaticReplies = Array.isArray(args.automaticReplies)
    ? args.automaticReplies.map(Number).filter((index) => Number.isInteger(index))
    : undefined;
  const result = await scoreProbe(prisma, {
    spaceId: context.spaceId,
    id: optionalText(args.probeId, 80) ?? "",
    quality: Number.isFinite(quality) && quality > 0 ? quality : null,
    followedUp: args.followedUp === true,
    conversive: typeof args.conversive === "boolean" ? args.conversive : undefined,
    summary: optionalText(args.summary, 500) ?? "",
    automaticReplies,
    personalized: typeof args.personalized === "boolean" ? args.personalized : undefined,
    automationEvidence: optionalText(args.automationEvidence, 200),
    createdByBotId: botId,
  });
  return result.ok ? { score: result.score } : { error: result.error };
}

/**
 * How many paid checks of a company's own records this run has asked for, this one included: a run that loses its way
 * cannot spend a workspace's month on them. Without the log of effects, only this call counts.
 */
async function paidCallsInRun(input: Parameters<typeof collectSignal>[0]): Promise<number> {
  const { externalEffect } = input.prisma;
  if (!externalEffect) return 1;
  const asked = await externalEffect
    .findMany({
      where: { runId: input.runId, kind: "signal_collect" },
      select: { request: true },
    })
    .catch(() => []);
  const paid = asked.filter((effect) => {
    const typeId = (effect.request as { typeId?: unknown } | null)?.typeId;
    return typeof typeId === "string" && signalCollector(typeId).kind === "company-data";
  }).length;
  return Math.max(1, paid);
}

/**
 * Whether a company outside the workspace's accounts may be checked in this run: one already among Discovery's
 * companies always may; otherwise only the first few distinct companies the run asked about, in the order it asked.
 */
async function withinUnknownAllowance(
  input: Parameters<typeof collectSignal>[0],
  company: string,
): Promise<boolean> {
  const { discoveryCandidate, externalEffect } = input.prisma;
  if (!discoveryCandidate || !externalEffect) return true;
  const known = await discoveryCandidate
    .findFirst({
      where: { spaceId: input.context.spaceId, name: { equals: company, mode: "insensitive" } },
      select: { id: true },
    })
    .catch(() => null);
  if (known) return true;
  const asked = await externalEffect
    .findMany({
      where: { runId: input.runId, kind: "signal_collect" },
      orderBy: { createdAt: "asc" },
      select: { request: true },
    })
    .catch(() => []);
  const order: string[] = [];
  for (const effect of asked) {
    const request = (effect.request ?? {}) as { company?: unknown; accountId?: unknown };
    if (request.accountId || typeof request.company !== "string") continue;
    const key = plainName(request.company);
    if (!order.includes(key)) order.push(key);
  }
  const position = order.indexOf(plainName(company));
  // A call not recorded yet comes after every recorded one.
  return (position === -1 ? order.length : position) < MAX_UNKNOWN_SIGNAL_COMPANIES;
}
