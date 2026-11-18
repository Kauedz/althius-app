import * as z from "zod";
import { BotAvatarSetSchema } from "./bot-avatar.js";
import { Id } from "./ids.js";
import { TeamMapWorkStatusSchema } from "./team-map.js";

export const ScreenComputerStatusSchema = z.enum([
  "starting",
  "working",
  "idle",
  "asleep",
  "off",
  "problem",
]);
export type ScreenComputerStatus = z.infer<typeof ScreenComputerStatusSchema>;

export const ScreenFrameItemSchema = z.object({
  botId: Id,
  botName: z.string(),
  botColor: z.string(),
  avatarSet: BotAvatarSetSchema.nullable().optional(),
  workStatus: TeamMapWorkStatusSchema,
  computerId: Id.nullable(),
  computerStatus: ScreenComputerStatusSchema,
  heldForTakeover: z.boolean(),
  /** Present only when a new or changed frame exists and is not withheld. */
  frameDataUrl: z.string().nullable(),
  frameHash: z.string().nullable(),
  /** True when the client's known hash matches the current frame hash. */
  unchanged: z.boolean(),
  capturedAt: z.string().nullable(),
  fromTurn: z.boolean(),
  stale: z.boolean(),
});
export type ScreenFrameItem = z.infer<typeof ScreenFrameItemSchema>;

export const ScreensFramesInput = z.object({
  botIds: z.array(Id).max(60).optional(),
  knownHashes: z.record(z.string(), z.string()).optional(),
});
export type ScreensFramesInputType = z.infer<typeof ScreensFramesInput>;

export const ScreensFramesOutputSchema = z.object({
  frames: z.array(ScreenFrameItemSchema),
  pollAfterMs: z.number().int().positive(),
});
export type ScreensFramesOutput = z.infer<typeof ScreensFramesOutputSchema>;
