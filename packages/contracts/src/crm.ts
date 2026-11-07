import * as z from "zod";
import { Id } from "./ids.js";

/** A CRM the workspace connected in Composio, where accounts can be sent. */
export const CrmDestinationSchema = z.object({
  /** The connection to send through. */
  id: Id,
  /** The Composio app, such as `hubspot`. */
  provider: z.string(),
  label: z.string(),
});
export type CrmDestination = z.infer<typeof CrmDestinationSchema>;

/** The most accounts one send takes: each is one call to the CRM. */
export const CRM_SEND_MAX_ACCOUNTS = 50;

export const SendToCrmInput = z.object({
  connectionId: Id,
  accountIds: z.array(Id).min(1).max(CRM_SEND_MAX_ACCOUNTS),
});
export type SendToCrmInput = z.infer<typeof SendToCrmInput>;

/** How many went in, and the ones the CRM refused, so a person can try them again. */
export const SendToCrmResultSchema = z.object({
  sent: z.number().int().nonnegative(),
  failed: z.array(Id),
});
export type SendToCrmResult = z.infer<typeof SendToCrmResultSchema>;
