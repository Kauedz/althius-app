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
]);
export type SignalProbeStatus = z.infer<typeof SignalProbeStatusSchema>;

/** The company's answer, as measured once the test is scored. */
export const ProbeScoreSchema = z.object({
  /** Minutes from the message to the first answer; null when nobody answered in the window. */
  firstReplyMinutes: z.number().nullable(),
  replies: z.number().int(),
  /** 1 (bad) to 5 (excellent), judged against the workspace's criteria. */
  quality: z.number().int().min(1).max(5).nullable(),
  /** The company asked a question back, offered a next step or wrote again unprompted. */
  followedUp: z.boolean(),
});
export type ProbeScore = z.infer<typeof ProbeScoreSchema>;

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
] as const;
export type ProbeSendError = (typeof PROBE_SEND_ERRORS)[number];
