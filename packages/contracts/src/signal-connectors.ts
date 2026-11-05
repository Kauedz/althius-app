import { z } from "zod";

/** Services a workspace can connect with its own key so more signals can run. */
export const SIGNAL_KEY_CONNECTORS = ["apify"] as const;
export const SignalKeyConnectorSchema = z.enum(SIGNAL_KEY_CONNECTORS);
export type SignalKeyConnector = z.infer<typeof SignalKeyConnectorSchema>;

/** The connections the signals screen gates activation on; a key is never read back. */
export const SignalConnectionsSchema = z.object({
  apify: z.boolean(),
  /** Someone in the workspace connected a hidden-customer WhatsApp. */
  whatsappProbe: z.boolean(),
  /** The workspace may add a key (an admin of the space). */
  canManage: z.boolean(),
});
export type SignalConnections = z.infer<typeof SignalConnectionsSchema>;

export const SaveSignalConnectorInput = z.object({
  connectorId: SignalKeyConnectorSchema,
  token: z.string().trim().min(8).max(400),
});
export type SaveSignalConnectorInput = z.infer<typeof SaveSignalConnectorInput>;

export const RemoveSignalConnectorInput = z.object({ connectorId: SignalKeyConnectorSchema });
export type RemoveSignalConnectorInput = z.infer<typeof RemoveSignalConnectorInput>;
