import { z } from "zod";
import { SequenceChannelSchema } from "./sequences.js";

/** A sender account is the person's own e-mail, WhatsApp or LinkedIn, connected through Unipile. */
export const SenderAccountStatusSchema = z.enum(["pending", "connected", "attention"]);
export type SenderAccountStatus = z.infer<typeof SenderAccountStatusSchema>;

export const SenderAccountSchema = z.object({
  channel: SequenceChannelSchema,
  /** Pending waits for the person to finish on Unipile's page; attention needs a reconnection. */
  status: SenderAccountStatusSchema,
  connectedAt: z.string().nullable(),
});
export type SenderAccount = z.infer<typeof SenderAccountSchema>;

export const ConnectSenderAccountInput = z.object({
  channel: SequenceChannelSchema,
  /** Reconnect the account the person already has instead of adding one. */
  reconnect: z.boolean().optional(),
});
export type ConnectSenderAccountInput = z.infer<typeof ConnectSenderAccountInput>;

/** Connecting through a bridge needs the person to have accepted the risk first. */
export const MatrixLoginStartInput = z.object({
  channel: SequenceChannelSchema,
  acceptedRisk: z.literal(true),
});
export type MatrixLoginStartInput = z.infer<typeof MatrixLoginStartInput>;

export const MatrixLoginWaitInput = z.object({
  channel: SequenceChannelSchema,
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
  loginId: z.string().min(1).max(200),
  stepId: z.string().min(1).max(200),
  values: z.record(z.string().min(1).max(100), z.string().max(1000)),
});
export type MatrixLoginSubmitInput = z.infer<typeof MatrixLoginSubmitInput>;

export const MatrixLoginCancelInput = z.object({
  channel: SequenceChannelSchema,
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

/** The deployment-wide Unipile credentials; only the deployment owner saves them. */
export const UnipileCredentialsInput = z.object({
  apiKey: z.string().trim().min(1).max(4096),
  webhookSecret: z.string().trim().min(1).max(4096),
});
export type UnipileCredentialsInput = z.infer<typeof UnipileCredentialsInput>;

export const UnipileSetupStateSchema = z.object({
  canConfigure: z.boolean(),
  configured: z.boolean(),
  /** The address Unipile calls with account and message events. */
  webhookUrl: z.string().url().nullable(),
});
export type UnipileSetupState = z.infer<typeof UnipileSetupStateSchema>;
