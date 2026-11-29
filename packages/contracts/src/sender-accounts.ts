import { z } from "zod";
import { Id } from "./ids.js";
import { SequenceChannelSchema } from "./sequences.js";

/** A sender account is the person's own e-mail, WhatsApp or LinkedIn used to send their sequences. */
export const SenderAccountStatusSchema = z.enum(["pending", "connected", "attention"]);
export type SenderAccountStatus = z.infer<typeof SenderAccountStatusSchema>;

export const SenderAccountSchema = z.object({
  channel: SequenceChannelSchema,
  /** Pending waits for the connection to finish; attention needs a reconnection. */
  status: SenderAccountStatusSchema,
  connectedAt: z.string().nullable(),
});
export type SenderAccount = z.infer<typeof SenderAccountSchema>;

/**
 * What a bridge login is for: the person's sequence sender, or the hidden-customer WhatsApp of the signals, a
 * separate number that only sends approved tests. Absent is a sequence sender, as before.
 */
/** sequence: a person's own sender; signal_probe: the hidden-customer WhatsApp; bot_line: the deployment's WhatsApp for talking to bots. */
export const SenderPurposeSchema = z.enum(["sequence", "signal_probe", "bot_line"]);

/** The number scanned for the bots' WhatsApp line is someone's own WhatsApp here: nobody could message it. */
export const WHATSAPP_LINE_IS_PERSONAL = "WHATSAPP_LINE_IS_PERSONAL";
/** LinkedIn cookies or cURL pasted by the user lacked required session tokens or failed parsing. */
export const LINKEDIN_COOKIES_INVALID = "LINKEDIN_COOKIES_INVALID";
/** LinkedIn rejected the provided browser cookies as expired or unauthorized. */
export const LINKEDIN_COOKIES_REJECTED = "FI.MAU.LINKEDIN.BAD_COOKIES";
/** LinkedIn flagged the login attempt from the bridge host IP. */
export const LINKEDIN_LOGIN_BLOCKED = "FI.MAU.LINKEDIN.LOGIN_BLOCKED";
/** A bot answers on one chat app: linking another is refused until the first is disconnected. */
export const BOT_ALREADY_LINKED = "BOT_ALREADY_LINKED";
export type SenderPurpose = z.infer<typeof SenderPurposeSchema>;

/** Connecting through a bridge needs the person to have accepted the risk first. */
export const MatrixLoginStartInput = z.object({
  channel: SequenceChannelSchema,
  acceptedRisk: z.literal(true),
  purpose: SenderPurposeSchema.optional(),
  flow: z.enum(["qr", "password", "cookies"]).optional(),
});
export type MatrixLoginStartInput = z.infer<typeof MatrixLoginStartInput>;

export const MatrixLoginWaitInput = z.object({
  channel: SequenceChannelSchema,
  purpose: SenderPurposeSchema.optional(),
  loginId: z.string().min(1).max(200),
  stepId: z.string().min(1).max(200),
});
export type MatrixLoginWaitInput = z.infer<typeof MatrixLoginWaitInput>;

/**
 * The answers to the fields of a login step, such as an e-mail and a password. They go to the bridge and are never
 * stored or logged.
 */
export const MatrixLoginSubmitInput = z.object({
  channel: SequenceChannelSchema,
  purpose: SenderPurposeSchema.optional(),
  loginId: z.string().min(1).max(200),
  stepId: z.string().min(1).max(200),
  values: z.record(z.string().min(1).max(100), z.string().max(1000)),
});
export type MatrixLoginSubmitInput = z.infer<typeof MatrixLoginSubmitInput>;

export const MatrixLoginCancelInput = z.object({
  channel: SequenceChannelSchema,
  purpose: SenderPurposeSchema.optional(),
  loginId: z.string().min(1).max(200),
});

/** Where a login through a bridge stands: a code to scan, fields to fill in, nothing new yet, or done. */
export const MatrixLoginStateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("qr"),
    loginId: z.string(),
    stepId: z.string(),
    /** What the QR code encodes. */
    qr: z.string(),
  }),
  z.object({
    status: z.literal("input"),
    loginId: z.string(),
    stepId: z.string(),
    fields: z.array(z.object({ id: z.string(), label: z.string(), secret: z.boolean() })),
  }),
  z.object({ status: z.literal("waiting") }),
  z.object({ status: z.literal("connected") }),
]);
export type MatrixLoginState = z.infer<typeof MatrixLoginStateSchema>;

export const SenderChannelInput = z.object({ channel: SequenceChannelSchema });
export type SenderChannelInput = z.infer<typeof SenderChannelInput>;

export const ValidateWhatsappInput = z.object({
  phone: z.string().trim().min(1).max(60),
  /** The contact the number belongs to: with it, a definite answer is kept on the contact. */
  contactId: Id.optional(),
});
export type ValidateWhatsappInput = z.infer<typeof ValidateWhatsappInput>;

export const ValidateWhatsappResultSchema = z.object({
  status: z.enum(["valid", "invalid", "unavailable", "no_account"]),
  identifier: z.string().nullable(),
});
export type ValidateWhatsappResult = z.infer<typeof ValidateWhatsappResultSchema>;
