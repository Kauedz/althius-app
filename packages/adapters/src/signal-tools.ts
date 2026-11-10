import { PLATFORM_ACTION_CREDITS, PROBE_MESSAGE_MAX_LENGTH } from "@althius/contracts";
import type { SignalSourceId } from "@althius/core/signal-catalog";
import { SIGNAL_SOURCES, signalCollector, signalTopic } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";
import {
  knownSignalKeys,
  probeCandidates,
  probePhone,
  probesToScore,
  proposeProbe,
  scoreProbe,
  spaceHasProbeAccount,
} from "@althius/db";
import { APIFY_ACTOR_UNSET, APIFY_NOT_CONNECTED } from "./composio-apify-collector.js";
import type { EnrichmentCredits } from "./enrichment-credits.js";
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

/**
 * Checks one account for one signal of the catalog through its default collector. Each source checked is charged
 * on its own, under the tool call's key plus the source, so a replayed call is not charged twice; a source that
 * fails is given back. Items already recorded on the account are left out. What the evidence means is for the bot
 * to judge: it records the ones that are real with `signal_add`.
 */
export async function collectSignal(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal">;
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
  if ((catalog.kind !== "treg" && catalog.kind !== "connector") || catalog.sources.length === 0) {
    return {
      error:
        catalog.kind === "active-probe"
          ? "This signal is a hidden-customer test: use probe_candidates and probe_propose."
          : "This signal has no automatic collector; look for it with web_search.",
    };
  }
  const accountId = optionalText(input.args.accountId, 80) ?? "";
  const account = await input.prisma.targetAccount.findFirst({
    where: { id: accountId, spaceId: input.context.spaceId, archivedAt: null },
    select: { id: true, name: true, domain: true },
  });
  if (!account) return { error: "Account not found." };
  const target: SignalTarget = {
    name: account.name,
    ...(account.domain ? { domain: account.domain } : {}),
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
  const sources: Array<{
    sourceId: SignalSourceId;
    items: SignalEvidence[];
    skipped?: string;
    error?: string;
  }> = [];
  let creditsSpent = 0;
  for (const sourceId of catalog.sources) {
    if (SIGNAL_SOURCES[sourceId].via === "apify") {
      // The workspace's own Apify, through Composio: Apify bills it, so no credits here.
      const result = await input.collector.collect(target, sourceId, {
        organizationId,
        spaceId: input.context.spaceId,
      });
      if (result.error) {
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
        continue;
      }
      const known = await knownSignalKeys(
        input.prisma,
        account.id,
        result.items.map((item) => item.dedupeKey),
      );
      sources.push({ sourceId, items: result.items.filter((item) => !known.has(item.dedupeKey)) });
      continue;
    }
    if (SIGNAL_SOURCES[sourceId].via !== "treg") {
      sources.push({ sourceId, items: [], skipped: "needs a connector" });
      continue;
    }
    if (!sourceCall(sourceId, target)) {
      sources.push({ sourceId, items: [], skipped: "needs a domain or a profile handle" });
      continue;
    }
    const credits = PLATFORM_ACTION_CREDITS["signal.source"];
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
      if (!sources.some((source) => source.items.length)) return { error: NO_CREDITS };
      sources.push({ sourceId, items: [], skipped: "no credits left" });
      break;
    }
    const result = await input.collector.collect(target, sourceId, {
      organizationId,
      spaceId: input.context.spaceId,
    });
    if (spent.entryId) {
      await input.credits.recordCost(spent.entryId, BigInt(result.costMicros));
      if (result.error) await input.credits.refund(spent.entryId);
    }
    if (!result.error) creditsSpent += credits;
    const known = await knownSignalKeys(
      input.prisma,
      account.id,
      result.items.map((item) => item.dedupeKey),
    );
    sources.push({
      sourceId,
      items: result.items.filter((item) => !known.has(item.dedupeKey)),
      ...(result.error ? { error: "The source did not answer." } : {}),
    });
  }
  return {
    typeId,
    account: { id: account.id, name: account.name, domain: account.domain },
    creditsSpent,
    sources,
    next: "Judge each item: record only real, recent evidence of this signal with signal_add, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey. Ignore the rest.",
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
