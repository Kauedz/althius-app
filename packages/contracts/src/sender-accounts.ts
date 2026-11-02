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
