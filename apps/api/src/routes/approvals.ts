import { deliverProspectReply, SequenceSendRefused } from "@althius/adapters";
import {
  claimProspectDraftForSend,
  completeProspectDraftSend,
  failProspectDraft,
  getProspectDraft,
  listPendingApprovals,
  listProspectDrafts,
  rejectProspectDraft,
  revertProspectDraftToPending,
  updateProspectDraft,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** The approvals the person's bots are waiting on, from every chat and prospect draft queue. */
export function approvalsRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  return {
    approvals: {
      list: authed.approvals.list.handler(({ context }) =>
        listPendingApprovals(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
        }),
      ),
      prospectDrafts: {
        list: authed.approvals.prospectDrafts.list.handler(async ({ context, input }) => {
          const drafts = await listProspectDrafts(deps.prisma, context.actor.spaceId, input ?? {});
          if (!deps.senderAvailability || drafts.length === 0) return drafts;

          // Refresh live sender availability for pending drafts so newly connected channels activate immediately.
          const channelStatus = new Map<string, boolean>();
          const enriched = await Promise.all(
            drafts.map(async (draft) => {
              if (draft.status !== "pending" || !draft.channel) return draft;
              let available = channelStatus.get(draft.channel);
              if (available === undefined) {
                available = await deps.senderAvailability!(
                  context.actor.spaceId,
                  context.actor.userId,
                  draft.channel,
                ).catch(() => draft.hasSenderAccount);
                channelStatus.set(draft.channel, available);
              }
              return available === draft.hasSenderAccount
                ? draft
                : { ...draft, hasSenderAccount: available };
            }),
          );
          return enriched;
        }),
        update: authed.approvals.prospectDrafts.update.handler(async ({ context, input }) => {
          const result = await updateProspectDraft(deps.prisma, context.actor.spaceId, input);
          if (!result.ok) throw refuse(result.error);
          return result.draft;
        }),
        approve: authed.approvals.prospectDrafts.approve.handler(async ({ context, input }) => {
          const { spaceId, userId } = context.actor;
          const draft = await getProspectDraft(deps.prisma, spaceId, input.id);
          if (!draft) throw refuse("Draft not found.");
          if (draft.status !== "pending") {
            throw refuse("Only pending drafts can be approved.");
          }
          if (!draft.channel) {
            throw refuse("Connect a sender account in Sequences before sending this draft.");
          }
          if (!draft.recipientAddress?.trim()) {
            throw refuse("Contact does not have an address for this channel.");
          }
          if (
            draft.channel === "linkedin" &&
            (draft.linkedinKind === "connection" || draft.linkedinKind === "connection_note")
          ) {
            throw refuse(
              "LinkedIn connection requests are sent manually from the contact profile.",
            );
          }

          const finalBody = (input.body ?? draft.body).trim();
          if (!finalBody) throw refuse("Message body cannot be empty.");
          if (finalBody === draft.originalBody.trim()) {
            throw refuse("Edit the message before approving; it still matches the original draft.");
          }
          const finalSubject =
            draft.channel === "email"
              ? (input.subject ?? draft.subject)?.trim() || `Re: ${draft.accountName}`
              : null;

          if (!deps.outboundSender) {
            throw refuse("No sender account connected for this channel.");
          }

          const claimed = await claimProspectDraftForSend(deps.prisma, spaceId, draft.id, {
            subject: finalSubject,
            body: finalBody,
          });
          if (!claimed) {
            throw refuse("This draft is already being processed or was already resolved.");
          }

          const now = new Date();
          try {
            const delivered = await deliverProspectReply(
              {
                prisma: deps.prisma,
                outboundSender: deps.outboundSender,
                onAccountChange: (id) => deps.accountEvents.notify(id),
              },
              {
                spaceId,
                senderUserId: userId,
                botId: draft.botId,
                accountId: draft.accountId,
                accountName: draft.accountName,
                contactId: draft.contactId,
                recipientName: draft.recipientName ?? draft.contactName,
                recipientAddress: draft.recipientAddress,
                channel: draft.channel,
                linkedinKind: draft.linkedinKind,
                subject: finalSubject,
                body: finalBody,
                now,
              },
            );

            return await completeProspectDraftSend(deps.prisma, spaceId, draft.id, {
              senderUserId: userId,
              approvedByUserId: userId,
              approvedAt: now,
              sentAt: now,
              interactionId: delivered.interactionId,
              subject: finalSubject,
              body: finalBody,
            });
          } catch (error) {
            if (error instanceof SequenceSendRefused) {
              const friendly =
                error.reason === "no_sender_account"
                  ? "No sender account connected for this channel."
                  : error.message;
              await revertProspectDraftToPending(deps.prisma, spaceId, draft.id, {
                errorMessage: friendly,
                ...(error.reason === "no_sender_account" ? { hasSenderAccount: false } : {}),
              });
              throw refuse(friendly);
            }
            const message =
              error instanceof Error
                ? error.message
                : "Send outcome is uncertain; check the channel before retrying.";
            await failProspectDraft(deps.prisma, spaceId, draft.id, message);
            throw new ORPCError("INTERNAL_SERVER_ERROR", {
              message:
                "The send could not be confirmed and may have gone out. Check the conversation before retrying.",
            });
          }
        }),
        reject: authed.approvals.prospectDrafts.reject.handler(async ({ context, input }) => {
          const result = await rejectProspectDraft(deps.prisma, context.actor.spaceId, input.id, {
            userId: context.actor.userId,
            reason: input.reason,
          });
          if (!result.ok) throw refuse(result.error);
          await deps.accountEvents?.notify(context.actor.spaceId).catch(() => undefined);
          return result.draft;
        }),
      },
    },
  };
}
