import { z } from "zod";
import { DEFAULT_EDITOR_MONTHLY_CREDIT_LIMIT } from "./discovery-qualification.js";
import { Id } from "./ids.js";

export const SpaceMemberRoleSchema = z.enum(["owner", "admin", "member", "viewer"]);
export type SpaceMemberRole = z.infer<typeof SpaceMemberRoleSchema>;

export const SpaceMemberSummarySchema = z.object({
  userId: Id,
  email: z.string().email(),
  name: z.string(),
  role: SpaceMemberRoleSchema,
  joinedAt: z.string(),
  isYou: z.boolean(),
  /** Monthly cap on Althius credits this member may spend; null means the role default (Editor 100, Dono no cap). */
  creditLimit: z.number().int().nonnegative().nullable().optional(),
  /** Credits this member spent since the 1st of the month. */
  creditsUsedThisMonth: z.number().int().nonnegative().optional(),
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

/** The member's effective monthly cap: null means no cap (Dono or legacy admin without a set limit). */
export function effectiveMemberCreditLimit(
  role: string,
  creditLimit: number | null | undefined,
): number | null {
  if (creditLimit != null) return creditLimit;
  const roles = role.split(",").map((r) => r.trim());
  if (roles.includes("owner") || roles.includes("admin")) return null;
  return DEFAULT_EDITOR_MONTHLY_CREDIT_LIMIT;
}

/** Leitor (viewer) may read and chat, never change the workspace. */
export function isViewerRole(role: string | null | undefined): boolean {
  if (!role) return false;
  const roles = role.split(",").map((r) => r.trim());
  return (
    roles.includes("viewer") && !roles.some((r) => r === "owner" || r === "admin" || r === "member")
  );
}

const VIEWER_WRITE_VERB =
  /^(create|update|delete|remove|set|save|add|upsert|write|edit|rename|archive|restore|import|send|enroll|approve|reject|decide|run|start|stop|enrich|discover|connect|disconnect|invite|cancel|move|toggle|publish|unpublish|transfer|win|flip|assign|accept|dismiss|exclude|include|refresh|clear|mark|lookup|locate|queue|reprocess|discard|install|uninstall|grant|revoke|reset|sync|watch|test|append|apply|duplicate|copy|pin|unpin|schedule|pause|resume|retry|confirm|submit|upload|attach|detach|link|unlink|merge|split|reorder|configure|enable|disable|end|answer|kill|forget|enqueue|check)/i;

/**
 * Whether a Leitor may call this RPC path (e.g. ["memory", "save"]). Chat (threads) and personal account
 * settings stay open; anything that looks like a change elsewhere is refused.
 */
export function viewerMayCallRpc(path: readonly string[]): boolean {
  const [first] = path;
  if (!first) return true;
  if (first === "threads" || first === "account" || first === "lgpd" || first === "bootstrap")
    return true;
  if (
    first === "spaces" &&
    (path[1] === "switch" ||
      path[1] === "list" ||
      path[2] === "list" ||
      path[2] === "acceptInvitation")
  )
    return true;
  const last = path[path.length - 1] ?? "";
  return !VIEWER_WRITE_VERB.test(last);
}
