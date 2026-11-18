import * as z from "zod";
import { BotAvatarSetSchema } from "./bot-avatar.js";
import { BotSectionSchema } from "./domain.js";
import { Id } from "./ids.js";

export const TeamMapWorkStatusSchema = z.enum(["working", "idle", "stopped"]);
export type TeamMapWorkStatus = z.infer<typeof TeamMapWorkStatusSchema>;

export const TeamMapBotSchema = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  sectionId: Id.nullable(),
  parentBotId: Id.nullable(),
  color: z.string(),
  avatarSet: BotAvatarSetSchema.optional(),
  fleetManagement: z.boolean(),
  chiefOfStaff: z.boolean(),
  workStatus: TeamMapWorkStatusSchema,
});
export type TeamMapBot = z.infer<typeof TeamMapBotSchema>;

export const TeamMapListOutputSchema = z.object({
  bots: z.array(TeamMapBotSchema),
  sections: z.array(BotSectionSchema),
});
export type TeamMapListOutput = z.infer<typeof TeamMapListOutputSchema>;

export const TeamMapBroadcastInput = z.object({
  message: z.string().trim().min(1).max(16_000),
  clientNonce: z.string().trim().min(1).max(120).optional(),
  confirmAll: z.boolean().optional(),
});
export type TeamMapBroadcastInput = z.infer<typeof TeamMapBroadcastInput>;

export const TeamMapBroadcastOutputSchema = z.object({
  requiresConfirm: z.boolean().optional(),
  recipientCount: z.number().int().nonnegative().optional(),
  deliveredTo: z.array(z.object({ botId: Id, name: z.string() })),
  chiefRouted: z.boolean(),
  stopped: z.boolean(),
  unknownTags: z.array(z.string()),
});
export type TeamMapBroadcastOutput = z.infer<typeof TeamMapBroadcastOutputSchema>;
