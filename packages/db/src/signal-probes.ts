import type { ProbeScore, SignalProbe, SignalProbeStatus } from "@althius/contracts";
import {
  autoReplyHints,
  CompanyRegistrySchema,
  monthStart,
  PROBE_ACCOUNT_COOLDOWN_DAYS,
  PROBE_MONTHLY_LIMIT,
  PROBE_REPLY_MAX_LENGTH,
  PROBE_REPLY_WINDOW_HOURS,
  probeTimings,
  probeVerdict,
} from "@althius/contracts";
import { createSignal } from "./accounts.js";
import type { PrismaClient } from "./client.js";

type ProbeDb = Pick<PrismaClient, "signalProbe">;
type ProbeRow = Awaited<ReturnType<PrismaClient["signalProbe"]["findFirstOrThrow"]>>;
type Reply = { at: string; text: string };

const DAY_MS = 24 * 60 * 60 * 1000;
/** A test counts against the limits from the moment it is approved, so a failed send does not. */
const COUNTED: SignalProbeStatus[] = ["sent", "replied", "scored"];
/** A draft a person can still act on: approve it, fix its number or discard it. */
const OPEN: SignalProbeStatus[] = ["proposed", "no_whatsapp"];
/** The most replies kept on one test. */
const MAX_REPLIES = 20;

function repliesOf(row: Pick<ProbeRow, "replies">): Reply[] {
  return Array.isArray(row.replies) ? (row.replies as Reply[]) : [];
}

export function toProbeDto(row: ProbeRow & { account?: { name: string } | null }): SignalProbe {
  const score = (row.score as ProbeScore | null) ?? null;
  const automatic = new Set(score?.automaticReplies ?? []);
  const sent = row.sentAt?.getTime() ?? null;
  return {
    id: row.id,
    accountId: row.accountId,
    accountName: row.account?.name ?? "",
    toPhone: row.toPhone,
    message: row.message,
    status: row.status as SignalProbeStatus,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
    firstReplyAt: row.firstReplyAt?.toISOString() ?? null,
    replies: repliesOf(row).map((reply, index) => ({
      at: reply.at,
      text: reply.text,
      secondsAfter:
        sent === null
          ? null
          : Math.max(0, Math.round((new Date(reply.at).getTime() - sent) / 1000)),
      automatic: automatic.has(index),
    })),
    score,
    summary: row.summary,
  };
}

/** How many tests the workspace sent this month. */
export async function probesUsedThisMonth(
  prisma: ProbeDb,
  spaceId: string,
  now: Date,
): Promise<number> {
  return prisma.signalProbe.count({
    where: { spaceId, status: { in: COUNTED }, sentAt: { gte: monthStart(now) } },
  });
}

/** Why a test of this account cannot go out now, or null when it can. */
export async function probeLimitFor(
  prisma: ProbeDb,
  spaceId: string,
  accountId: string,
  now: Date,
): Promise<"monthly_limit" | "account_cooldown" | null> {
  if ((await probesUsedThisMonth(prisma, spaceId, now)) >= PROBE_MONTHLY_LIMIT) {
    return "monthly_limit";
  }
  const recent = await prisma.signalProbe.findFirst({
    where: {
      spaceId,
      accountId,
      status: { in: COUNTED },
      sentAt: { gte: new Date(now.getTime() - PROBE_ACCOUNT_COOLDOWN_DAYS * DAY_MS) },
    },
    select: { id: true },
  });
  return recent ? "account_cooldown" : null;
}

/**
 * A draft written by a bot, waiting for a person to approve it. One open draft per account; an account still in its
 * cooldown, or a month already at the limit, gets none.
 */
export async function proposeProbe(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount">,
  input: {
    spaceId: string;
    accountId: string;
    toPhone: string;
    message: string;
    userId: string;
    createdByBotId?: string | null;
    createdByUserId?: string | null;
    /** What the bridge said about the number; false keeps the draft aside as having no WhatsApp. */
    onWhatsApp?: boolean | null;
  },
  now: Date,
): Promise<{ ok: true; probe: SignalProbe } | { ok: false; error: string }> {
  const account = await prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { name: true },
  });
  if (!account) return { ok: false, error: "Account not found." };
  const limit = await probeLimitFor(prisma, input.spaceId, input.accountId, now);
  if (limit === "monthly_limit") return { ok: false, error: "The monthly test limit is reached." };
  if (limit === "account_cooldown") {
    return { ok: false, error: "This account was tested in the last 90 days." };
  }
  const open = await prisma.signalProbe.findFirst({
    where: { spaceId: input.spaceId, accountId: input.accountId, status: { in: OPEN } },
    select: { id: true },
  });
  if (open) return { ok: false, error: "This account already has a test waiting for approval." };
  const row = await prisma.signalProbe.create({
    data: {
      spaceId: input.spaceId,
      accountId: input.accountId,
      userId: input.userId,
      toPhone: input.toPhone,
      message: input.message,
      status: input.onWhatsApp === false ? "no_whatsapp" : "proposed",
      createdByBotId: input.createdByBotId ?? null,
      createdByUserId: input.createdByUserId ?? null,
    },
  });
  return { ok: true, probe: toProbeDto({ ...row, account }) };
}

/** The workspace's tests, newest first, for the signals screen. */
export async function listProbes(
  prisma: ProbeDb,
  spaceId: string,
  limit = 30,
): Promise<SignalProbe[]> {
  const rows = await prisma.signalProbe.findMany({
    where: { spaceId, status: { not: "rejected" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    include: { account: { select: { name: true } } },
  });
  return rows.map(toProbeDto);
}

/**
 * Takes an approved draft for sending, once: only a proposed test moves to sent, so a double click or two
 * instances send it once. The message is the one the person approved.
 */
export async function claimProbeForSend(
  prisma: ProbeDb,
  input: { spaceId: string; id: string; userId: string; message: string; toPhone?: string },
  now: Date,
): Promise<boolean> {
  const { count } = await prisma.signalProbe.updateMany({
    where: { id: input.id, spaceId: input.spaceId, status: { in: OPEN } },
    data: {
      status: "sent",
      message: input.message,
      ...(input.toPhone ? { toPhone: input.toPhone } : {}),
      userId: input.userId,
      approvedByUserId: input.userId,
      approvedAt: now,
      sentAt: now,
    },
  });
  return count === 1;
}

export async function markProbe(
  prisma: ProbeDb,
  id: string,
  data: { status?: SignalProbeStatus; creditEntryId?: string | null },
): Promise<void> {
  await prisma.signalProbe.update({ where: { id }, data });
}

/** The number checked has no WhatsApp: the draft waits for another one, with the text the person left. */
export async function markProbeNoWhatsApp(
  prisma: ProbeDb,
  input: { spaceId: string; id: string; toPhone: string; message: string },
): Promise<void> {
  await prisma.signalProbe.updateMany({
    where: { id: input.id, spaceId: input.spaceId, status: { in: OPEN } },
    data: { status: "no_whatsapp", toPhone: input.toPhone, message: input.message },
  });
}

export async function rejectProbe(prisma: ProbeDb, spaceId: string, id: string): Promise<void> {
  await prisma.signalProbe.updateMany({
    where: { id, spaceId, status: { in: OPEN } },
    data: { status: "rejected" },
  });
}

/** A message the company sent in a test's room: kept on the test, never on the account's history. */
export async function recordProbeReply(
  prisma: ProbeDb,
  probeId: string,
  text: string,
  at: Date,
): Promise<"recorded" | "ignored"> {
  const row = await prisma.signalProbe.findUnique({ where: { id: probeId } });
  if (!row || (row.status !== "sent" && row.status !== "replied")) return "ignored";
  const replies = repliesOf(row);
  if (replies.length >= MAX_REPLIES) return "ignored";
  replies.push({ at: at.toISOString(), text: text.trim().slice(0, PROBE_REPLY_MAX_LENGTH) });
  await prisma.signalProbe.update({
    where: { id: probeId },
    data: { replies, status: "replied", firstReplyAt: row.firstReplyAt ?? at },
  });
  return "recorded";
}

/**
 * The tests ready to be judged: answered ones once the window has passed since the message, and unanswered ones
 * likewise (scored as no answer). The bot reads the replies and scores them.
 */
export async function probesToScore(prisma: ProbeDb, spaceId: string, now: Date) {
  const rows = await prisma.signalProbe.findMany({
    where: {
      spaceId,
      status: { in: ["sent", "replied"] },
      sentAt: { lte: new Date(now.getTime() - PROBE_REPLY_WINDOW_HOURS * 60 * 60 * 1000) },
    },
    orderBy: { sentAt: "asc" },
    take: 10,
    include: { account: { select: { name: true } } },
  });
  return rows.map((row) => {
    const replies = repliesOf(row);
    const hints = autoReplyHints({ sentAt: row.sentAt, message: row.message, replies });
    return {
      id: row.id,
      accountId: row.accountId,
      accountName: row.account.name,
      message: row.message,
      sentAt: row.sentAt?.toISOString() ?? null,
      replies: replies.map((reply, index) => ({ ...reply, ...hints[index] })),
    };
  });
}

/** What is measured without judgement: when the first answer came and how many there were. */
export function probeMetrics(
  row: Pick<ProbeRow, "sentAt" | "firstReplyAt" | "replies">,
): Pick<ProbeScore, "firstReplyMinutes" | "replies"> {
  const minutes =
    row.sentAt && row.firstReplyAt
      ? Math.max(0, Math.round((row.firstReplyAt.getTime() - row.sentAt.getTime()) / 60_000))
      : null;
  return { firstReplyMinutes: minutes, replies: repliesOf(row).length };
}

/** A wait as people read it: "3 s", "12 min", "2 h 10 min". */
export function formatProbeWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * The phrase of the signal a test makes. A bot answering, a person answering late and a generic answer are what make
 * the company a prospect, so they lead.
 */
export function probePhrase(score: ProbeScore): string {
  const human =
    score.firstHumanReplySeconds === null || score.firstHumanReplySeconds === undefined
      ? `nenhum humano em ${PROBE_REPLY_WINDOW_HOURS} h`
      : `humano em ${formatProbeWait(score.firstHumanReplySeconds)}`;
  const generic = score.personalized === false ? " · sem personalização" : "";
  const verdict =
    score.verdict === "good"
      ? "bom"
      : score.verdict === "average"
        ? "regular"
        : score.verdict === "poor"
          ? "ruim"
          : "";
  const judged = [
    verdict,
    score.conversive === true
      ? "conversivo"
      : score.conversive === false
        ? "simples, sem conversão"
        : "",
  ]
    .filter(Boolean)
    .map((part) => ` · ${part}`)
    .join("");
  if (score.replies === 0)
    return `Teste de atendimento: sem resposta em ${PROBE_REPLY_WINDOW_HOURS} h`;
  if (score.automated) {
    const bot =
      score.firstAutoReplySeconds === null || score.firstAutoReplySeconds === undefined
        ? "bot respondeu"
        : `bot respondeu em ${formatProbeWait(score.firstAutoReplySeconds)}`;
    return `Atendimento automatizado: ${bot} · ${human}${generic}${judged}`;
  }
  return `Teste de atendimento: ${human}, nota ${score.quality ?? "-"}/5${generic}${judged}`;
}

/**
 * Records the judgement of a test and the signal it makes on the account, with the exchange as its evidence. The
 * timing comes from the timestamps; which answers were automatic, the quality, the follow-up and the summary come
 * from the bot, with the hints from the text when it does not say. An automatic answer counts against the score: the
 * lead waits for a person and gets nothing about what they asked.
 */
export async function scoreProbe(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount" | "targetAccountSignal">,
  input: {
    spaceId: string;
    id: string;
    quality: number | null;
    followedUp: boolean;
    /** The answer asked about the need or offered a quote, a visit or a next step; follows `followedUp` when absent. */
    conversive?: boolean | undefined;
    summary: string;
    /** Positions (from 0) of the replies a bot or auto-responder sent; the hints decide when absent. */
    automaticReplies?: number[] | undefined;
    /** The answers used what was asked; the hints decide when absent. */
    personalized?: boolean | undefined;
    automationEvidence?: string | undefined;
    createdByBotId?: string | null;
    createdByUserId?: string | null;
  },
): Promise<{ ok: true; score: ProbeScore } | { ok: false; error: string }> {
  const row = await prisma.signalProbe.findFirst({
    where: { id: input.id, spaceId: input.spaceId },
  });
  if (!row) return { ok: false, error: "Test not found." };
  if (row.status !== "sent" && row.status !== "replied") {
    return { ok: false, error: "This test is not waiting for a score." };
  }
  const replies = repliesOf(row);
  const hints = autoReplyHints({ sentAt: row.sentAt, message: row.message, replies });
  const automatic = new Set(
    input.automaticReplies
      ? input.automaticReplies.filter(
          (index) => Number.isInteger(index) && index >= 0 && index < replies.length,
        )
      : hints.flatMap((hint, index) => (hint.likelyAutomatic ? [index] : [])),
  );
  const metrics = probeMetrics(row);
  const answered = metrics.replies > 0;
  const timings = probeTimings(row.sentAt, replies, automatic);
  const automated = automatic.size > 0;
  const humanHints = hints.filter((_, index) => !automatic.has(index));
  const personalized = answered
    ? (input.personalized ?? humanHints.some((hint) => !hint.reasons.includes("generic")))
    : false;
  let quality =
    answered && input.quality !== null ? Math.min(5, Math.max(1, Math.round(input.quality))) : null;
  if (quality !== null) {
    // A bot in front of the lead, no person in the window, or an answer that ignores the question all cost points.
    if (automated) quality -= 1;
    if (timings.firstHumanReplySeconds === null) quality = Math.min(quality, 2);
    if (!personalized) quality = Math.min(quality, 3);
    quality = Math.max(1, quality);
  }
  const reasons = [
    ...new Set(hints.flatMap((hint, index) => (automatic.has(index) ? hint.reasons : []))),
  ];
  const score: ProbeScore = {
    ...metrics,
    quality,
    followedUp: answered && input.followedUp,
    ...timings,
    automated,
    automaticReplies: [...automatic].sort((a, b) => a - b),
    verdict: probeVerdict(quality),
    conversive: answered && (input.conversive ?? input.followedUp),
    personalized,
    automationEvidence: automated
      ? input.automationEvidence?.trim().slice(0, 200) || reasons.join(", ") || null
      : null,
  };
  const summary = input.summary.trim().slice(0, 500);
  const firstReply = replies[0];
  const signal = await createSignal(
    prisma,
    input.spaceId,
    {
      accountId: row.accountId,
      phrase: probePhrase(score).slice(0, 200),
      source: "WhatsApp (cliente oculto)",
      typeId: "lead-oculto",
      snippet: (firstReply?.text ?? summary).slice(0, 500) || undefined,
      ...(row.sentAt ? { publishedAt: row.sentAt.toISOString() } : {}),
      confidence: 1,
      dedupeKey: `probe:${row.id}`,
    },
    {
      createdByBotId: input.createdByBotId ?? null,
      createdByUserId: input.createdByUserId ?? null,
    },
    { detector: "active-probe", payload: { probeId: row.id, ...score, summary } },
  );
  await prisma.signalProbe.update({
    where: { id: row.id },
    data: {
      status: "scored",
      score,
      summary,
      signalId: signal.ok ? signal.value.id : null,
    },
  });
  return { ok: true, score };
}

/** A WhatsApp number as the bridge dials it: digits with the country code, Brazil's when it is missing. */
export function probePhone(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if (digits.length >= 12 && digits.length <= 13 && digits.startsWith("55")) return digits;
  return null;
}

/**
 * The accounts a test could go to now: with a company phone in the registry, not tested in the last 90 days and with
 * no draft waiting; and what is left of the month.
 */
export async function probeCandidates(
  prisma: Pick<PrismaClient, "signalProbe" | "targetAccount">,
  spaceId: string,
  now: Date,
  limit = 20,
) {
  const used = await probesUsedThisMonth(prisma, spaceId, now);
  const blocked = await prisma.signalProbe.findMany({
    where: {
      spaceId,
      OR: [
        { status: "proposed" },
        {
          status: { in: COUNTED },
          sentAt: { gte: new Date(now.getTime() - PROBE_ACCOUNT_COOLDOWN_DAYS * DAY_MS) },
        },
        { status: "no_whatsapp" },
      ],
    },
    select: { accountId: true },
  });
  const skip = new Set(blocked.map((row) => row.accountId));
  const rows = await prisma.targetAccount.findMany({
    where: { spaceId, archivedAt: null, legalIdentifier: { not: null } },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, name: true, domain: true, segment: true, registryData: true },
  });
  const accounts = [];
  for (const row of rows) {
    if (skip.has(row.id)) continue;
    const registry = CompanyRegistrySchema.safeParse(row.registryData).data;
    const phone = probePhone(registry?.phone);
    if (!phone) continue;
    accounts.push({
      accountId: row.id,
      name: row.name,
      domain: row.domain,
      segment: row.segment,
      activity: registry?.mainActivity ?? null,
      city: registry?.city ?? null,
      phone,
    });
    if (accounts.length >= limit) break;
  }
  return { monthlyLimit: PROBE_MONTHLY_LIMIT, usedThisMonth: used, accounts };
}
