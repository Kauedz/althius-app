import { listPendingApprovals } from "@althius/db";
import type { RouterContext } from "./context.js";

/** The approvals the person's bots are waiting on, from every chat. */
export function approvalsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  return {
    approvals: {
      list: authed.approvals.list.handler(({ context }) =>
        listPendingApprovals(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
        }),
      ),
    },
  };
}
