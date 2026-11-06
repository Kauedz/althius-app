import { LGPD_TERM_VERSION } from "@althius/contracts";
import {
  addCandidate,
  dismissCandidate,
  excludeCandidate,
  hasRememberedLgpd,
  isLgpdCovered,
  listCandidateRows,
  listExclusionRows,
  recordLgpdAcceptance,
  restoreExclusion,
  sendCandidateToAccounts,
  toCandidateDto,
  toExclusionDto,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Companies proposed to a workspace, and the term a person accepts before one of them becomes an account. */
export function discoveryRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  return {
    discovery: {
      list: authed.discovery.list.handler(async ({ context, input }) => {
        const rows = await listCandidateRows(deps.prisma, context.actor.spaceId, input.status);
        return rows.map(toCandidateDto);
      }),
      add: authed.discovery.add.handler(async ({ context, input }) => {
        const result = await addCandidate(deps.prisma, context.actor.spaceId, input, {
          source: "manual",
          createdByUserId: context.actor.userId,
        });
        if ("error" in result) throw refuse(result.error);
        return result;
      }),
      send: authed.discovery.send.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        // The term is enforced here, not only on the screen: without it nothing becomes an account.
        const accepted = await isLgpdCovered(deps.prisma, {
          spaceId,
          userId,
          kind: "discovery_send",
          version: LGPD_TERM_VERSION,
        });
        if (!accepted) {
          throw new ORPCError("FORBIDDEN", { message: "LGPD_ACCEPTANCE_REQUIRED" });
        }
        const result = await sendCandidateToAccounts(deps.prisma, spaceId, input.id, userId);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(spaceId);
        return result.value;
      }),
      dismiss: authed.discovery.dismiss.handler(async ({ context, input }) => {
        const result = await dismissCandidate(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
      exclude: authed.discovery.exclude.handler(async ({ context, input }) => {
        const result = await excludeCandidate(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
      exclusions: authed.discovery.exclusions.handler(async ({ context }) => {
        const rows = await listExclusionRows(deps.prisma, context.actor.spaceId);
        return rows.map(toExclusionDto);
      }),
      restoreExclusion: authed.discovery.restoreExclusion.handler(async ({ context, input }) => {
        const result = await restoreExclusion(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
    },
    lgpd: {
      status: authed.lgpd.status.handler(async ({ context, input }) => ({
        kind: input.kind,
        version: LGPD_TERM_VERSION,
        accepted: await hasRememberedLgpd(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          kind: input.kind,
          version: LGPD_TERM_VERSION,
        }),
      })),
      accept: authed.lgpd.accept.handler(async ({ context, input }) => {
        await recordLgpdAcceptance(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          kind: input.kind,
          version: LGPD_TERM_VERSION,
          remember: input.remember,
        });
        return { kind: input.kind, version: LGPD_TERM_VERSION, accepted: input.remember };
      }),
    },
  };
}
