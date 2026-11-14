import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/** What an assistant connected from outside may do. Reading only; anything that writes or spends comes later. */
export const ASSISTANT_READ_SCOPE = "althius:read";
/** Lets an assistant keep its access without asking the person to sign in again. */
export const ASSISTANT_REFRESH_SCOPE = "offline_access";
export const ASSISTANT_SCOPES = [ASSISTANT_READ_SCOPE, ASSISTANT_REFRESH_SCOPE] as const;

/** The paths of the assistant server, relative to the public origin of the app. */
export const ASSISTANT_MCP_PATH = "/api/mcp";
export const ASSISTANT_RESOURCE_METADATA_PATH = "/api/mcp/resource-metadata";
/** Where the sign-in, the choice of space and the consent for an assistant are shown in the web app. */
export const ASSISTANT_CONNECT_PATH = "/connect";

/** An assistant a person connected to one space. */
export const AssistantAccessSchema = z.object({
  clientId: Id,
  name: z.string(),
  connectedAt: IsoDate,
  lastUsedAt: IsoDate.nullable(),
});
export type AssistantAccess = z.infer<typeof AssistantAccessSchema>;

export const AssistantsInfoSchema = z.object({
  /** False when the deployment keeps the server off. */
  enabled: z.boolean(),
  /** The address a person pastes into the other assistant. */
  serverUrl: z.string(),
});
export type AssistantsInfo = z.infer<typeof AssistantsInfoSchema>;

/** The assistant a person is about to allow, as its own registration names it. */
export const AssistantClientSchema = z.object({
  name: z.string(),
  /** Where the assistant asks to send the person back: shown so a lookalike cannot pass as another. */
  redirectHost: z.string().nullable(),
});
export type AssistantClient = z.infer<typeof AssistantClientSchema>;
