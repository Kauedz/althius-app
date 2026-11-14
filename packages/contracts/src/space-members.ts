import { z } from "zod";
import { Id } from "./ids.js";

export const SpaceMemberRoleSchema = z.enum(["owner", "admin", "member"]);
export type SpaceMemberRole = z.infer<typeof SpaceMemberRoleSchema>;

export const SpaceMemberSummarySchema = z.object({
  userId: Id,
  email: z.string().email(),
  name: z.string(),
  role: SpaceMemberRoleSchema,
  joinedAt: z.string(),
  isYou: z.boolean(),
});
export type SpaceMemberSummary = z.infer<typeof SpaceMemberSummarySchema>;

export const SpaceInvitationSummarySchema = z.object({
  id: Id,
  spaceId: Id.optional(),
  email: z.string().email(),
  role: SpaceMemberRoleSchema,
  status: z.enum(["pending", "accepted", "canceled", "rejected", "expired"]),
  expiresAt: z.string(),
  createdAt: z.string(),
  inviterName: z.string(),
  inviteUrl: z.string().url().optional(),
  /** Only on the answer to an invitation just made: whether the e-mail really went out. The link is there to share when it did not. */
  emailSent: z.boolean().optional(),
});
export type SpaceInvitationSummary = z.infer<typeof SpaceInvitationSummarySchema>;

export const SpaceMembersViewSchema = z.object({
  members: z.array(SpaceMemberSummarySchema),
  invitations: z.array(SpaceInvitationSummarySchema),
  seats: z.object({
    used: z.number().int().nonnegative(),
    limit: z.number().int().nonnegative().nullable(),
  }),
  canManage: z.boolean(),
  yourRole: SpaceMemberRoleSchema,
});
export type SpaceMembersView = z.infer<typeof SpaceMembersViewSchema>;
