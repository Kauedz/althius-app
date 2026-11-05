import { z } from "zod";

/**
 * The connections the signals screen gates activation on. Apify is the workspace's Apify app connected through
 * Composio, like any other app; nothing here holds a key.
 */
export const SignalConnectionsSchema = z.object({
  /** Someone in the workspace connected Apify through Composio and it is active. */
  apify: z.boolean(),
  /** Composio is set up on this server, so Apify can be connected at all. */
  apifyAvailable: z.boolean(),
  /** Someone in the workspace connected a hidden-customer WhatsApp. */
  whatsappProbe: z.boolean(),
  /** This person may connect Apify for the workspace (an owner or admin). */
  canManage: z.boolean(),
});
export type SignalConnections = z.infer<typeof SignalConnectionsSchema>;
