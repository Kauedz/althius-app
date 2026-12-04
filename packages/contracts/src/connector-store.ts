// W3a: connector store contracts.
// Copiado do OpenBot: packages/contracts/src/team-protocol/whatsapp-connector-v1.ts -> packages/contracts/src/connector-store.ts
// (formas de connection, sender, pairingRequest e linkState adaptadas a zod e ao espaço do Althius)
import { z } from "zod";
import { Id } from "./ids.js";

export const CONNECTOR_PROVIDERS = ["whatsapp", "linkedin", "email"] as const;
export const ConnectorProviderSchema = z.enum(CONNECTOR_PROVIDERS);
export type ConnectorProvider = z.infer<typeof ConnectorProviderSchema>;

/** personal = "Meu número pessoal"; bot_only = "Um número só para o bot". */
export const ConnectorModeSchema = z.enum(["personal", "bot_only"]);
export type ConnectorMode = z.infer<typeof ConnectorModeSchema>;

/** matrix = ponte mautrix; baileys = reserva quando a ponte falha; composio = Gmail/Outlook; imap = IMAP/SMTP. */
export const ConnectorTransportSchema = z.enum(["matrix", "baileys", "composio", "imap"]);
export type ConnectorTransport = z.infer<typeof ConnectorTransportSchema>;

export const ConnectorLinkStatusSchema = z.enum([
  "pending",
  "connected",
  "attention",
  "disconnected",
]);
export type ConnectorLinkStatus = z.infer<typeof ConnectorLinkStatusSchema>;

/** Copiado do OpenBot: packages/contracts/src/ipc-messaging.ts (MESSAGING_LIMITS do WhatsApp). */
export const WHATSAPP_SENDER_LIMITS = {
  name: 256,
  allowedSenders: 200,
  pendingRequests: 3,
  groups: 500,
} as const;

export const ConnectorSenderSchema = z.object({
  id: z.string().min(1).max(128),
  kind: z.enum(["contact", "group"]),
  name: z.string().max(256),
  readOnly: z.boolean(),
});
export type ConnectorSender = z.infer<typeof ConnectorSenderSchema>;

export const ConnectorPairingRequestSchema = z.object({
  code: z.string().max(16),
  senderId: z.string().max(64),
  name: z.string().max(256),
  expiresAt: z.string(),
});
export type ConnectorPairingRequest = z.infer<typeof ConnectorPairingRequestSchema>;

/** One linked number/account of the person in the space. */
export const ConnectorLinkSchema = z.object({
  id: Id,
  provider: ConnectorProviderSchema,
  mode: ConnectorModeSchema,
  transport: ConnectorTransportSchema,
  status: ConnectorLinkStatusSchema,
  enabled: z.boolean(),
  address: z.string().nullable(),
  displayName: z.string().nullable(),
  statusReactions: z.boolean(),
  workingMessage: z.boolean(),
  connectedAt: z.string().nullable(),
  allowedSenders: z.array(ConnectorSenderSchema),
  pendingRequests: z.array(ConnectorPairingRequestSchema),
});
export type ConnectorLink = z.infer<typeof ConnectorLinkSchema>;

/** What each provider in the store can do on this deployment right now. */
export const ConnectorProviderStateSchema = z.object({
  provider: ConnectorProviderSchema,
  /** The Matrix bridge of this provider is configured (WhatsApp, LinkedIn). */
  bridgeAvailable: z.boolean(),
  /** The Baileys fallback can be used for WhatsApp on this server. */
  fallbackAvailable: z.boolean(),
  links: z.array(ConnectorLinkSchema),
});
export type ConnectorProviderState = z.infer<typeof ConnectorProviderStateSchema>;

export const ConnectorStoreOverviewSchema = z.object({
  providers: z.array(ConnectorProviderStateSchema),
});
export type ConnectorStoreOverview = z.infer<typeof ConnectorStoreOverviewSchema>;

export const ConnectorLinkStartInput = z.object({
  provider: z.enum(["whatsapp", "linkedin"]),
  acceptedRisk: z.literal(true),
  mode: ConnectorModeSchema.default("personal"),
  /** qr = código QR; code = código de pareamento (WhatsApp); password/cookies = LinkedIn. */
  method: z.enum(["qr", "code", "password", "cookies"]).default("qr"),
  /** The phone number, for the pairing code. */
  phoneNumber: z.string().trim().max(32).nullable().optional(),
});
export type ConnectorLinkStartInput = z.infer<typeof ConnectorLinkStartInput>;

export const ConnectorLinkStepInput = z.object({
  linkId: Id,
  loginId: z.string().min(1).max(200),
  stepId: z.string().min(1).max(200),
});

export const ConnectorLinkSubmitInput = ConnectorLinkStepInput.extend({
  values: z.record(z.string().min(1).max(100), z.string().max(4000)),
});

export const ConnectorLinkCancelInput = z.object({
  linkId: Id,
  loginId: z.string().min(1).max(200).optional(),
});

/** Where a link is: risk to accept, phone to type, QR, pairing code, fields, waiting, linked or failed. */
export const ConnectorLinkStateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("qr"),
    linkId: Id,
    loginId: z.string(),
    stepId: z.string(),
    qr: z.string(),
    transport: ConnectorTransportSchema,
  }),
  z.object({
    status: z.literal("code"),
    linkId: Id,
    loginId: z.string(),
    stepId: z.string(),
    code: z.string(),
    transport: ConnectorTransportSchema,
  }),
  z.object({
    status: z.literal("input"),
    linkId: Id,
    loginId: z.string(),
    stepId: z.string(),
    fields: z.array(z.object({ id: z.string(), label: z.string(), secret: z.boolean() })),
    transport: ConnectorTransportSchema,
  }),
  z.object({ status: z.literal("waiting"), linkId: Id, transport: ConnectorTransportSchema }),
  z.object({
    status: z.literal("linked"),
    linkId: Id,
    address: z.string().nullable(),
    transport: ConnectorTransportSchema,
  }),
  z.object({
    status: z.literal("failed"),
    linkId: Id,
    error: z.string(),
    transport: ConnectorTransportSchema,
  }),
]);
export type ConnectorLinkState = z.infer<typeof ConnectorLinkStateSchema>;

export const ConnectorLinkIdInput = z.object({ linkId: Id });

export const ConnectorLinkSettingsInput = z.object({
  linkId: Id,
  mode: ConnectorModeSchema.optional(),
  enabled: z.boolean().optional(),
  statusReactions: z.boolean().optional(),
  workingMessage: z.boolean().optional(),
  displayName: z.string().trim().max(120).nullable().optional(),
});

export const ConnectorSenderAddInput = z.object({
  linkId: Id,
  sender: z.object({
    id: z.string().trim().min(1).max(128),
    kind: z.enum(["contact", "group"]),
    name: z.string().trim().max(256).optional(),
  }),
});

export const ConnectorSenderRemoveInput = z.object({
  linkId: Id,
  senderId: z.string().min(1).max(128),
});

export const ConnectorSenderAccessInput = ConnectorSenderRemoveInput.extend({
  readOnly: z.boolean(),
});

export const ConnectorRequestAnswerInput = z.object({
  linkId: Id,
  code: z.string().min(1).max(16),
  approve: z.boolean(),
});

export const ConnectorGroupsSchema = z.object({
  groups: z.array(z.object({ id: z.string(), name: z.string() })),
});

/** E-mail by IMAP/SMTP (OpenBot EmailConnect), besides Gmail/Outlook through Composio. */
export const ConnectorEmailServerSchema = z.object({
  host: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["tls", "starttls"]),
});
export type ConnectorEmailServer = z.infer<typeof ConnectorEmailServerSchema>;

export const ConnectorEmailPresetSchema = z.object({
  providerId: z.string(),
  auth: z.enum(["password", "app-password", "oauth-only"]),
  imap: ConnectorEmailServerSchema,
  smtp: ConnectorEmailServerSchema,
  helpUrl: z.string().nullable(),
});
export type ConnectorEmailPreset = z.infer<typeof ConnectorEmailPresetSchema>;

export const ConnectorEmailDetectInput = z.object({ address: z.string().trim().min(3).max(320) });
export const ConnectorEmailDetectResultSchema = z.object({
  preset: ConnectorEmailPresetSchema.nullable(),
});

export const ConnectorEmailConnectInput = z.object({
  address: z.string().trim().email().max(320),
  password: z.string().min(1).max(500),
  username: z.string().trim().max(320).optional(),
  imap: ConnectorEmailServerSchema,
  smtp: ConnectorEmailServerSchema,
});
export type ConnectorEmailConnectInput = z.infer<typeof ConnectorEmailConnectInput>;
