import {
  CRM_APPS,
  type CrmSyncDeps,
  CrmUnavailable,
  checkAccountInCrm,
  confirmAccountCrm,
  connectedCrms,
  createCompanyInCrm,
  createComposioCrmProvider,
  crmLabel,
  importFromCrm,
  READABLE_CRMS,
  syncAccountNotes,
} from "@althius/adapters";
import { AccountLocationSchema, locationQuery } from "@althius/contracts";
import { linkAccountToCrm } from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Sending accounts to the CRM the workspace connected in Composio, and reading from it. */
export function crmRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });
  const sync: CrmSyncDeps = {
    prisma: deps.prisma,
    composio: async () =>
      (await deps.integrationSettings?.resolve("composio").catch(() => undefined)) ?? undefined,
  };
  /** A CRM that does not answer is no reason to lose what the person was doing: it is said, and nothing changes. */
  const unavailable = (error: unknown) =>
    error instanceof CrmUnavailable ? refuse("The CRM did not answer. Try again.") : error;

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
        const composio = await sync.composio();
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
            const created = await createCompanyInCrm({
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
            if (!created.ok) {
              failed.push(account.id);
              return;
            }
            sent += 1;
            // With the record's id the account is tied to it and is In CRM; without, only the send is kept.
            const linked = created.externalId
              ? await linkAccountToCrm(deps.prisma, spaceId, account.id, {
                  provider: connection.provider,
                  externalId: created.externalId,
                  externalName: account.name,
                  matchedBy: "sent",
                })
              : null;
            if (!linked?.ok) {
              await deps.prisma.targetAccount.updateMany({
                where: { id: account.id, spaceId },
                data: { crmName: crmLabel(connection.provider), sentToCrmAt: new Date() },
              });
            }
          }),
        );
        if (sent > 0) await deps.accountEvents.notify(spaceId);
        return { sent, failed };
      }),
      check: authed.crm.check.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        try {
          const crms = await connectedCrms(sync, spaceId, userId);
          const result = await checkAccountInCrm(sync, {
            spaceId,
            accountId: input.accountId,
            crms,
          });
          if (result.status === "linked") {
            // The CRM's notes come with the tie; a failure to read them does not undo it.
            await syncAccountNotes(sync, { spaceId, accountId: input.accountId, crms }).catch(
              () => undefined,
            );
            await deps.accountEvents.notify(spaceId);
          }
          return result;
        } catch (error) {
          throw unavailable(error);
        }
      }),
      confirm: authed.crm.confirm.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        try {
          const crms = await connectedCrms(sync, spaceId, userId);
          const result = await confirmAccountCrm(sync, { spaceId, ...input, crms });
          if (result.status === "linked") {
            await syncAccountNotes(sync, { spaceId, accountId: input.accountId, crms }).catch(
              () => undefined,
            );
            await deps.accountEvents.notify(spaceId);
          }
          return result;
        } catch (error) {
          throw unavailable(error);
        }
      }),
      import: authed.crm.import.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const connection = await deps.prisma.connection.findFirst({
          where: {
            id: input.connectionId,
            spaceId,
            userId,
            connectorId: "composio",
            provider: { in: READABLE_CRMS },
            status: "connected",
          },
          select: { id: true, provider: true, displayName: true, providerRef: true },
        });
        const composio = connection ? await sync.composio() : undefined;
        const crm =
          connection && composio
            ? createComposioCrmProvider({ composio, spaceId, userId, connection })
            : null;
        if (!crm) throw refuse("That CRM is not connected.");
        try {
          const result = await importFromCrm(sync, {
            spaceId,
            userId,
            crm,
            cursor: input.cursor,
            dryRun: input.dryRun,
            includeUnmatched: input.includeUnmatched,
          });
          if (!input.dryRun && result.created + result.existing > 0) {
            await deps.accountEvents.notify(spaceId);
          }
          return result;
        } catch (error) {
          throw unavailable(error);
        }
      }),
    },
  };
}
