import { z } from "zod";
import { Id } from "./ids.js";

export const PublishedPageStatusSchema = z.enum(["live", "unpublished", "taken_down"]);
export type PublishedPageStatus = z.infer<typeof PublishedPageStatusSchema>;

export const PublishedPageAccessSchema = z.enum(["link"]);
export type PublishedPageAccess = z.infer<typeof PublishedPageAccessSchema>;

export const PublishedPageSummarySchema = z.object({
  id: Id,
  spaceId: Id,
  botId: Id,
  botName: z.string().optional(),
  slug: z.string().min(16),
  title: z.string().min(1).max(160),
  url: z.string().min(1),
  access: PublishedPageAccessSchema,
  status: PublishedPageStatusSchema,
  fileCount: z.number().int().positive(),
  totalBytes: z.number().int().nonnegative(),
  contentHash: z.string().min(1),
  publishedAt: z.string().datetime(),
  unpublishedAt: z.string().datetime().nullable(),
});
export type PublishedPageSummary = z.infer<typeof PublishedPageSummarySchema>;

export const PublishedPageArtifactPayloadSchema = z.object({
  id: Id,
  slug: z.string().min(16),
  title: z.string().min(1).max(160),
  url: z.string().min(1),
  status: PublishedPageStatusSchema,
  fileCount: z.number().int().positive(),
  totalBytes: z.number().int().nonnegative(),
  publishedAt: z.string().datetime(),
});
export type PublishedPageArtifactPayload = z.infer<typeof PublishedPageArtifactPayloadSchema>;
