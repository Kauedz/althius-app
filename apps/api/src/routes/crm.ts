import { CRM_APPS, crmLabel, sendAccountToCrm } from "@althius/adapters";
import { AccountLocationSchema, locationQuery } from "@althius/contracts";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Sending accounts to the CRM the workspace connected in Composio. */
export function crmRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;

  return {
    crm: {
      // Only a CRM that is connected right now, and that accounts can be sent to, is offered.
      destinations: authed.crm.destinations.handler(async ({ context }) => {
        const rows = await deps.prisma.connection.findMany({
          where: {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            connectorId: "composio",
            provider: { in: Object.keys(CRM_APPS) },
            status: "connected",
          },
          orderBy: { updatedAt: "desc" },
          select: { id: true, provider: true },
        });
        return rows.map((row) => ({
          id: row.id,
          provider: row.provider,
          label: crmLabel(row.provider),
        }));
      }),
      send: authed.crm.send.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const connection = await deps.prisma.connection.findFirst({
          where: {
            id: input.connectionId,
            spaceId,
            userId,
            connectorId: "composio",
            provider: { in: Object.keys(CRM_APPS) },
            status: "connected",
          },
          select: { id: true, provider: true, displayName: true, providerRef: true },
        });
        if (!connection) {
          throw new ORPCError("BAD_REQUEST", { message: "That CRM is not connected." });
        }
        const composio = await deps.integrationSettings?.resolve("composio").catch(() => undefined);
        if (!composio) {
          throw new ORPCError("BAD_REQUEST", { message: "That CRM is not connected." });
        }
        const accounts = await deps.prisma.targetAccount.findMany({
          where: { spaceId, id: { in: input.accountIds } },
          select: { id: true, name: true, domain: true, segment: true, location: true },
        });
        const found = new Set(accounts.map((account) => account.id));
        const failed = input.accountIds.filter((id) => !found.has(id));
        let sent = 0;
        await Promise.all(
          accounts.map(async (account) => {
            const location = AccountLocationSchema.safeParse(account.location).data;
            const ok = await sendAccountToCrm({
              composio,
              spaceId,
              userId,
              connection,
              account: {
                name: account.name,
                domain: account.domain,
                segment: account.segment,
                address: location ? locationQuery(location) : null,
              },
            });
            if (!ok) {
              failed.push(account.id);
              return;
            }
            sent += 1;
            await deps.prisma.targetAccount.updateMany({
              where: { id: account.id, spaceId },
              data: { crmName: crmLabel(connection.provider), sentToCrmAt: new Date() },
            });
          }),
        );
        if (sent > 0) await deps.accountEvents.notify(spaceId);
        return { sent, failed };
      }),
    },
  };
}
