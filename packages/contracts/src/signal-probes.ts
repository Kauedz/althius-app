import { z } from "zod";

/** Hidden-customer tests a workspace may send in a calendar month. */
export const PROBE_MONTHLY_LIMIT = 10;
/** Days before the same account can be tested again. */
export const PROBE_ACCOUNT_COOLDOWN_DAYS = 90;
/** How long a test waits for the company's answer before it is scored as unanswered. */
export const PROBE_REPLY_WINDOW_HOURS = 24;
/** The longest message a test sends, and the most of each reply kept. */
export const PROBE_MESSAGE_MAX_LENGTH = 600;
export const PROBE_REPLY_MAX_LENGTH = 1000;

export const SignalProbeStatusSchema = z.enum([
  "proposed",
  "sent",
  "replied",
  "scored",
  "rejected",
  "failed",
  // The number is not on WhatsApp: nothing went out and nothing was charged; a person may try another number.
  "no_whatsapp",
]);
export type SignalProbeStatus = z.infer<typeof SignalProbeStatusSchema>;

/** How good the service was, from the quality: 4 and 5 good, 3 average, 1 and 2 poor. */
export const ProbeVerdictSchema = z.enum(["good", "average", "poor"]);
export type ProbeVerdict = z.infer<typeof ProbeVerdictSchema>;

export function probeVerdict(quality: number | null): ProbeVerdict | null {
  if (quality === null) return null;
  return quality >= 4 ? "good" : quality === 3 ? "average" : "poor";
}

/** The company's answer, as measured once the test is scored. */
export const ProbeScoreSchema = z.object({
  /** Minutes from the message to the first answer; null when nobody answered in the window. */
  firstReplyMinutes: z.number().nullable(),
  replies: z.number().int(),
  /** 1 (bad) to 5 (excellent), judged against the workspace's criteria. */
  quality: z.number().int().min(1).max(5).nullable(),
  /** The company asked a question back, offered a next step or wrote again unprompted. */
  followedUp: z.boolean(),
  /** Seconds to the first automatic answer (a bot, an AI or an away message); null when none came. */
  firstAutoReplySeconds: z.number().nullable().optional(),
  /** Seconds to the first answer a person wrote; null when no person answered in the window. */
  firstHumanReplySeconds: z.number().nullable().optional(),
  /** A bot or auto-responder answered: it slows the lead down and makes the score worse. */
  automated: z.boolean().optional(),
  /** The answers used what was asked; false when they were generic or canned. */
  personalized: z.boolean().optional(),
  /** Why the answer looked automatic, in a few words. */
  automationEvidence: z.string().nullable().optional(),
  /** Positions (from 0) of the replies a bot or auto-responder sent. */
  automaticReplies: z.array(z.number().int()).optional(),
  /** Good, average or poor, from the quality; null when nobody answered. */
  verdict: ProbeVerdictSchema.nullable().optional(),
  /** The answer moved the lead toward a sale: it asked about the need or offered a quote, a visit or a next step. False is a simple answer that only informs. */
  conversive: z.boolean().optional(),
});
export type ProbeScore = z.infer<typeof ProbeScoreSchema>;

/** One message the company sent back. */
export const ProbeReplySchema = z.object({
  at: z.string(),
  text: z.string(),
  /** Seconds after the test went out. */
  secondsAfter: z.number().nullable(),
  /** A bot or auto-responder wrote it; false for a person or while the test is not scored. */
  automatic: z.boolean(),
});
export type ProbeReply = z.infer<typeof ProbeReplySchema>;

export const SignalProbeSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  accountName: z.string(),
  toPhone: z.string(),
  message: z.string(),
  status: SignalProbeStatusSchema,
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  firstReplyAt: z.string().nullable(),
  replies: z.array(ProbeReplySchema),
  score: ProbeScoreSchema.nullable(),
  summary: z.string().nullable(),
});
export type SignalProbe = z.infer<typeof SignalProbeSchema>;

/** What the signals screen needs to set the hidden customer up and approve its tests. */
export const ProbeSetupSchema = z.object({
  /** The deployment has the WhatsApp bridge. */
  bridged: z.boolean(),
  /** The person's own probe WhatsApp, when connected. */
  connectedAt: z.string().nullable(),
  usedThisMonth: z.number().int(),
  monthlyLimit: z.number().int(),
  creditsPerTest: z.number().int(),
  probes: z.array(SignalProbeSchema),
});
export type ProbeSetup = z.infer<typeof ProbeSetupSchema>;

export const ApproveProbeInput = z.object({
  id: z.string().min(1).max(64),
  /** The message as the person left it after reading the draft. */
  message: z.string().trim().min(1).max(PROBE_MESSAGE_MAX_LENGTH),
  /** Another number for the company, when the one on file has no WhatsApp. */
  phone: z.string().trim().min(8).max(40).optional(),
});
export type ApproveProbeInput = z.infer<typeof ApproveProbeInput>;

export const RejectProbeInput = z.object({ id: z.string().min(1).max(64) });
export type RejectProbeInput = z.infer<typeof RejectProbeInput>;

/** Why an approved test did not go out. */
export const PROBE_SEND_ERRORS = [
  "not_found",
  "not_proposed",
  "no_probe_account",
  "monthly_limit",
  "account_cooldown",
  "no_credits",
  "send_failed",
  "no_whatsapp",
  "invalid_phone",
] as const;
export type ProbeSendError = (typeof PROBE_SEND_ERRORS)[number];

/** An answer this fast after the question was not typed by a person. */
export const PROBE_INSTANT_REPLY_SECONDS = 10;

export type AutoReplyReason = "instant" | "menu" | "canned" | "repeated" | "generic";

const MENU =
  /\bdigite\s*(?:o\s*)?(?:n[uú]mero\s*)?\d|\bop[cç][aã]o\s*\d|\bmenu\b|escolha uma (?:das )?op|selecione uma op|(?:^|\n)\s*\d\s*[-–).:]\s*\S[^\n]*\n\s*\d\s*[-–).:]/i;
/** Words only a bot or an auto-responder writes about itself. */
const BOT_MARKER =
  /assistente virtual|atendente virtual|mensagem autom[aá]tica|resposta autom[aá]tica|atendimento autom[aá]tico|\bchat ?bot\b|\brob[oô]\b|sou (?:a|o) (?:assistente|ia\b|intelig[eê]ncia)|em breve (?:um|uma) de nossos|nosso hor[aá]rio de atendimento|fora do hor[aá]rio|agradecemos (?:o|seu) contato/i;
/** Stock phrases a person may also type, so they only count next to another sign. */
const STOCK_PHRASE =
  /obrigad[oa] por entrar em contato|seja bem[- ]vind[oa]|como (?:posso|podemos) (?:te |lhe )?ajudar/i;

const normalized = (text: string | null | undefined) =>
  (text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The words of the question that say what it was about (not greetings or fillers). */
function specificWords(text: string | null | undefined): Set<string> {
  return new Set(
    normalized(text)
      .split(" ")
      .filter((word) => word.length >= 5),
  );
}

/**
 * What the timestamps and the text say about each answer before anyone judges it: whether it came too fast for a
 * person, offered a menu, read like a canned message, repeated an earlier one or ignored what was asked. The bot
 * that scores the test reads these hints and makes the call.
 */
export function autoReplyHints(input: {
  sentAt: Date | string | null;
  message: string;
  replies: { at: string; text: string }[];
}): { secondsAfter: number | null; likelyAutomatic: boolean; reasons: AutoReplyReason[] }[] {
  const sent = input.sentAt ? new Date(input.sentAt).getTime() : null;
  const asked = specificWords(input.message);
  const seen = new Map<string, number>();
  for (const reply of input.replies) {
    const key = normalized(reply.text);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return input.replies.map((reply) => {
    const seconds =
      sent === null ? null : Math.max(0, Math.round((new Date(reply.at).getTime() - sent) / 1000));
    const reasons: AutoReplyReason[] = [];
    if (seconds !== null && seconds <= PROBE_INSTANT_REPLY_SECONDS) reasons.push("instant");
    if (MENU.test(reply.text)) reasons.push("menu");
    const marker = BOT_MARKER.test(reply.text);
    if (marker || STOCK_PHRASE.test(reply.text)) reasons.push("canned");
    const key = normalized(reply.text);
    if (key && (seen.get(key) ?? 0) > 1) reasons.push("repeated");
    const words = specificWords(reply.text);
    if (asked.size > 0 && ![...words].some((word) => asked.has(word))) reasons.push("generic");
    // A generic answer or a stock greeting is how many people write too; alone they do not mark a bot.
    const strong = reasons.some(
      (reason) => reason === "instant" || reason === "menu" || reason === "repeated",
    );
    return { secondsAfter: seconds, likelyAutomatic: strong || marker, reasons };
  });
}

/** Seconds from the question to the first automatic answer and to the first answer a person wrote. */
export function probeTimings(
  sentAt: Date | string | null,
  replies: { at: string }[],
  automatic: ReadonlySet<number>,
): { firstAutoReplySeconds: number | null; firstHumanReplySeconds: number | null } {
  const sent = sentAt ? new Date(sentAt).getTime() : null;
  const after = (index: number) => {
    const reply = replies[index];
    return sent === null || !reply
      ? null
      : Math.max(0, Math.round((new Date(reply.at).getTime() - sent) / 1000));
  };
  const auto = replies.findIndex((_, index) => automatic.has(index));
  const human = replies.findIndex((_, index) => !automatic.has(index));
  return {
    firstAutoReplySeconds: auto >= 0 ? after(auto) : null,
    firstHumanReplySeconds: human >= 0 ? after(human) : null,
  };
}
