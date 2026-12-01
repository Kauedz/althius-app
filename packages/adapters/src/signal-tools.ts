import {
  PLATFORM_ACTION_CREDITS,
  PROBE_MESSAGE_MAX_LENGTH,
  SIGNAL_CHECK_ACTION,
  SIGNAL_CREDITS_PER_COMPANY,
} from "@althius/contracts";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import {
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
  recordAgentSearchLog,
  scoreProbe,
  spaceHasProbeAccount,
} from "@althius/db";
import type { DiscardedSignalItem } from "./company-search-variants.js";
import { classifySignalItem } from "./company-search-variants.js";
import { APIFY_ACTOR_UNSET, APIFY_NOT_CONNECTED } from "./composio-apify-collector.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
import {
  collectBndesByCnpj,
  collectLicitacoesByCnpj,
  collectReengajamentoFromCrm,
  collectRegistroFromReceita,
} from "./native-signal-collectors.js";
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
  discarded?: DiscardedSignalItem[];
  queriesAttempted?: string[];
  strategiesTried?: string[];
  usefulFacts?: string[];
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
/** What a bot hears when it asks about a company that is not one of the workspace's accounts. */
export const SIGNALS_ONLY_ACCOUNTS =
  "Signals are checked only on the companies in Minhas contas. To check this one, bring it into the accounts first (discovery_search finds it, account_create adds it). Say this in one short sentence.";

export async function collectSignal(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal"> &
    Partial<
      Pick<
        PrismaClient,
        | "$queryRaw"
        | "agentSearchLog"
        | "discoveryCandidate"
        | "externalEffect"
        | "signalCheck"
        | "targetInteraction"
        | "targetSequence"
      >
    >;
  collector: SignalCollectorProvider;
  credits: EnrichmentCredits;
  context: { spaceId: string; userId: string };
  botId: string;
  runId: string;
  threadId?: string;
  effectKey: string;
  args: Record<string, unknown>;
  fetcher?: typeof fetch;
  now?: Date;
}) {
  const typeId = optionalText(input.args.typeId, 80) ?? "";
  const catalog = signalCollector(typeId);
  if (!catalog) return { error: "typeId is not a signal of the catalog." };
  if (
    (catalog.kind !== "treg" &&
      catalog.kind !== "connector" &&
      catalog.kind !== "public-free" &&
      catalog.kind !== "internal") ||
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
  if (!account) return { error: SIGNALS_ONLY_ACCOUNTS };
  const owned = account;
  const name = owned.name;
  const domain = owned.domain ?? optionalText(input.args.domain, 120);
  const cnpj = (owned.legalIdentifier ?? optionalText(input.args.cnpj, 30) ?? "").replace(
    /\D/g,
    "",
  );
  const now = input.now ?? new Date();
  const windowDays =
    typeof input.args.windowDays === "number" &&
    Number.isFinite(input.args.windowDays) &&
    input.args.windowDays > 0
      ? Math.min(365, Math.floor(input.args.windowDays))
      : 90;
  const target: SignalTarget = {
    name,
    ...(optionalText(input.args.tradeName, 120)
      ? { tradeName: optionalText(input.args.tradeName, 120) }
      : {}),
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
  const filterAndClassify = async (items: SignalEvidence[]) => {
    const known = await knownSignalKeys(
      input.prisma,
      owned.id,
      items.map((item) => item.dedupeKey),
    );
    const kept: SignalEvidence[] = [];
    const discarded: DiscardedSignalItem[] = [];
    for (const item of items) {
      const verdict = classifySignalItem(item, {
        now,
        windowDays,
        knownDedupeKeys: known,
        target,
      });
      if (verdict.keep) kept.push(item);
      else discarded.push(verdict.discarded);
    }
    return { kept, discarded };
  };
  const logSourceAudit = async (entry: {
    sourceId: SignalSourceId;
    queriesAttempted?: string[];
    strategiesTried?: string[];
    kept: SignalEvidence[];
    discarded: DiscardedSignalItem[];
    usefulFacts?: string[];
    error?: string;
  }) => {
    if (typeof input.prisma.agentSearchLog?.create !== "function") return;
    const outcome = entry.error
      ? "error"
      : entry.kept.length > 0
        ? "found"
        : entry.discarded.length > 0
          ? "discarded"
          : "empty";
    const urlsVisited = [
      ...entry.kept.map((item) => item.url),
      ...entry.discarded.map((item) => item.url),
    ].filter((u): u is string => Boolean(u));
    const snippets = [
      ...entry.kept.map((item) => ({
        ...(item.url ? { url: item.url } : {}),
        title: item.title,
        snippet: item.snippet,
        publishedAt: item.publishedAt,
      })),
      ...entry.discarded.map((item) => ({
        ...(item.url ? { url: item.url } : {}),
        title: item.title,
        snippet: item.snippet,
        publishedAt: item.publishedAt,
        discardReason: `${item.reason}: ${item.detail}`,
      })),
    ];
    await recordAgentSearchLog(input.prisma as Pick<PrismaClient, "agentSearchLog">, {
      spaceId: input.context.spaceId,
      botId: input.botId,
      threadId: input.threadId ?? null,
      runId: input.runId,
      accountId: owned.id,
      signalTypeId: typeId,
      toolName: "signal_collect",
      query:
        entry.queriesAttempted && entry.queriesAttempted.length > 0
          ? entry.queriesAttempted.join(" | ")
          : `${name} (${typeId}:${entry.sourceId})`,
      strategy: entry.strategiesTried?.join(",") ?? entry.sourceId,
      source: entry.sourceId,
      resultCount: entry.kept.length + entry.discarded.length,
      urlsVisited,
      snippets,
      outcome,
      discardReason:
        entry.error ??
        (entry.discarded.length > 0
          ? [...new Set(entry.discarded.map((d) => d.reason))].join(", ")
          : null),
      usefulFacts: entry.usefulFacts?.length ? entry.usefulFacts : null,
    }).catch(() => undefined);
  };
  const sources: SourceCheck[] = [];
  let connectApp = false;
  let outOfCredits = false;
  /** The run's charge for this account: one credit however many signals or sources it checks (a replay is the same charge). */
  let charge: { entryId: string | null } | null = null;
  const charged = async (): Promise<boolean> => {
    if (charge) return true;
    const spent = await input.credits.spend({
      organizationId,
      credits: SIGNAL_CREDITS_PER_COMPANY,
      action: SIGNAL_CHECK_ACTION,
      spaceId: input.context.spaceId,
      userId: input.context.userId,
      botId: input.botId,
      runId: input.runId,
      source: `signal-check:${input.runId}:${owned.id}`,
    });
    if (!spent.ok) {
      outOfCredits = true;
      return false;
    }
    charge = { entryId: spent.entryId };
    return true;
  };
  /** Checks one source and says whether the next one may still be tried. */
  const check = async (sourceId: SignalSourceId): Promise<boolean> => {
    const via = SIGNAL_SOURCES[sourceId].via;
    // Native zero-credit public & internal collectors: never charge platform credits.
    if (via === "public-free" || via === "internal") {
      const nativeResult =
        sourceId === "pncp-tenders"
          ? await collectLicitacoesByCnpj({
              cnpj,
              companyName: name,
              windowDays,
              fetcher: input.fetcher,
              now,
            })
          : sourceId === "bndes-operations"
            ? await collectBndesByCnpj({
                cnpj,
                companyName: name,
                windowDays,
                fetcher: input.fetcher,
                now,
              })
            : sourceId === "receita-registry"
              ? await collectRegistroFromReceita({
                  prisma: input.prisma,
                  cnpj,
                  companyName: name,
                  now,
                })
              : await collectReengajamentoFromCrm({
                  prisma: input.prisma,
                  spaceId: input.context.spaceId,
                  accountId: owned.id,
                  now,
                });
      const { kept, discarded } = await filterAndClassify(nativeResult.items);
      sources.push({
        sourceId,
        items: kept,
        ...(discarded.length > 0 ? { discarded } : {}),
        ...(nativeResult.queriesAttempted.length > 0
          ? { queriesAttempted: nativeResult.queriesAttempted }
          : {}),
        ...(nativeResult.usefulFacts.length > 0 ? { usefulFacts: nativeResult.usefulFacts } : {}),
        ...(nativeResult.error ? { error: nativeResult.error } : {}),
      });
      await logSourceAudit({
        sourceId,
        queriesAttempted: nativeResult.queriesAttempted,
        strategiesTried: [sourceId],
        kept,
        discarded,
        usefulFacts: nativeResult.usefulFacts,
        error: nativeResult.error,
      });
      return true;
    }
    if (via === "apify") {
      // Routed collector uses workspace Apify when connected or falls back to open-web Dual-Engine;
      // the run's single company credit covers all checked sources for this account.
      if (!(await charged())) {
        sources.push({ sourceId, items: [], skipped: "no credits left" });
        return false;
      }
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
        await logSourceAudit({ sourceId, kept: [], discarded: [], error: result.error });
        return true;
      }
      const { kept, discarded } = await filterAndClassify(result.items);
      sources.push({
        sourceId,
        items: kept,
        ...(discarded.length > 0 ? { discarded } : {}),
        ...(result.queriesAttempted?.length ? { queriesAttempted: result.queriesAttempted } : {}),
        ...(result.strategiesTried?.length ? { strategiesTried: result.strategiesTried } : {}),
        ...(result.usefulFacts?.length ? { usefulFacts: result.usefulFacts } : {}),
      });
      await logSourceAudit({
        sourceId,
        queriesAttempted: result.queriesAttempted,
        strategiesTried: result.strategiesTried,
        kept,
        discarded,
        usefulFacts: result.usefulFacts,
      });
      return true;
    }
    if (via !== "treg") {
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
    if (!(await charged())) {
      await room?.settle(0).catch(() => undefined);
      sources.push({ sourceId, items: [], skipped: "no credits left" });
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
    const { kept, discarded } = await filterAndClassify(result.items);
    sources.push({
      sourceId,
      items: kept,
      ...(discarded.length > 0 ? { discarded } : {}),
      ...(result.queriesAttempted?.length ? { queriesAttempted: result.queriesAttempted } : {}),
      ...(result.strategiesTried?.length ? { strategiesTried: result.strategiesTried } : {}),
      ...(result.usefulFacts?.length ? { usefulFacts: result.usefulFacts } : {}),
      ...(result.error ? { error: "The source did not answer." } : {}),
    });
    await logSourceAudit({
      sourceId,
      queriesAttempted: result.queriesAttempted,
      strategiesTried: result.strategiesTried,
      kept,
      discarded,
      usefulFacts: result.usefulFacts,
      error: result.error,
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
  // Nothing could be checked (every source failed or was missing): the company's credit goes back.
  const settled = charge as { entryId: string | null } | null;
  let creditsSpent = settled ? SIGNAL_CREDITS_PER_COMPANY : 0;
  if (settled?.entryId && !sources.some((source) => !source.skipped && !source.error)) {
    await input.credits.refund(settled.entryId).catch(() => undefined);
    creditsSpent = 0;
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
  const discardedItems = sources.flatMap((source) => source.discarded ?? []);
  const usefulFacts = [...new Set(sources.flatMap((source) => source.usefulFacts ?? []))];
  const queriesAttempted = sources.flatMap((source) => source.queriesAttempted ?? []);
  return {
    typeId,
    account: { id: owned.id, name: owned.name, domain: owned.domain },
    company: name,
    found: found(),
    creditsSpent,
    sources,
    ...(discardedItems.length > 0 ? { discardedItems } : {}),
    ...(usefulFacts.length > 0 ? { usefulFacts } : {}),
    ...(queriesAttempted.length > 0 ? { queriesAttempted } : {}),
    ...(connectApp && found() === 0 ? { connect: "apify" } : {}),
    next:
      found() > 0
        ? "Judge each item: record only real, recent evidence of this signal with signal_add, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey. Ignore the rest."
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
