import { callAnalyzeJob } from "@althius/adapter-kit";
import {
  BrasilApiRegistry,
  createCallFollowUpProposal,
  defaultPostalCodes,
  FallbackRegistry,
  ReceitaWsRegistry,
  SequenceSendRefused,
} from "@althius/adapters";
import type { AccountEvent, Interaction } from "@althius/contracts";
import {
  ACCOUNT_LIST_LIMIT,
  AccountLocationSchema,
  INTERACTION_NOTE_MAX_LENGTH,
  mergeLocation,
  NO_SHOW_STAGE,
  normalizeCnpj,
  normalizePostalCode,
} from "@althius/contracts";
import {
  acceptCallAnalysisNote,
  activeCrmLink,
  addContactHandle,
  assignInboxThread,
  clearAccountRegistry,
  contactWatching,
  createAccount,
  createContact,
  createInteraction,
  decideContact,
  deleteContacts,
  deleteSignal,
  discardCallAnalysisNote,
  enqueueCallAnalysis,
  ensureNoShowFollowUpSequence,
  flipBridgedInteraction,
  getAccountDetailRow,
  importAccounts,
  interactionVisibleTo,
  isSpaceOwner,
  listAccountRows,
  listContactRows,
  listInboxThreadStates,
  listInteractionRows,
  listReplyNotices,
  listSignalRows,
  markAccountInCrm,
  markInboxThreadRead,
  markMatrixAccountAttention,
  previewImportAccounts,
  readReplyNotices,
  removeContactHandle,
  resolveAccountLinks,
  setAccountArchived,
  setAccountLocation,
  setAccountNextStep,
  setAccountRegistry,
  setAccountWon,
  setContactWatch,
  toAccountDetailDto,
  toAccountDto,
  toAccountNoteDto,
  toCallAnalysisDto,
  toContactDto,
  toCrmLinkDto,
  toInteractionDto,
  toSignalDto,
  transferAccount,
  updateAccount,
  updateContact,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { ensureContactPhotos } from "../contact-photos.js";
import { syncIdealCompanies } from "../ideal-companies.js";
import type { RouterContext } from "./context.js";
import { HEARTBEAT_MS, SESSION_RECHECK_MS } from "./shared.js";

const CONTACT_LIST_LIMIT = 1_000;

/** The accounts a workspace prospects, their contacts, and the stream that tells the screen they changed. */
export function targetAccountsRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });
  const accountDto = (row: Parameters<typeof toAccountDto>[0]) => toAccountDto(row, new Date());

  return {
    accounts: {
      list: authed.accounts.list.handler(async ({ context, input }) => {
        const filter = {
          ...input,
          assignedUserId: input.mineOnly ? context.actor.userId : input.assignedUserId,
        };
        const rows = await listAccountRows(
          deps.prisma,
          context.actor.spaceId,
          filter,
          ACCOUNT_LIST_LIMIT,
        );
        const now = new Date();
        const allContacts = rows.flatMap((row) => row.contacts);
        void ensureContactPhotos(deps, context.actor.spaceId, allContacts, now);
        return rows.map((row) => toAccountDto(row, now));
      }),
      get: authed.accounts.get.handler(async ({ context, input }) => {
        const row = await getAccountDetailRow(deps.prisma, context.actor.spaceId, input.id);
        if (!row) throw refuse("Account not found.");
        const link = await activeCrmLink(deps.prisma, context.actor.spaceId, input.id);
        // What the company base found for this CNPJ shows until a person writes or takes off a profile.
        const found =
          row.legalIdentifier?.length === 14
            ? await deps.prisma.companyEnrichment.findUnique({
                where: { cnpj: row.legalIdentifier },
                select: { instagram: true, linkedin: true, facebook: true },
              })
            : null;
        return {
          ...toAccountDetailDto(row, new Date()),
          links: resolveAccountLinks(row.socialLinks, found),
          crmLink: link ? toCrmLinkDto(link) : null,
        };
      }),
      refreshRegistry: authed.accounts.refreshRegistry.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const row = await getAccountDetailRow(deps.prisma, spaceId, input.id);
        if (!row) throw refuse("Account not found.");
        const cnpj = normalizeCnpj(input.cnpj ?? row.legalIdentifier ?? "");
        if (!cnpj) throw refuse("Enter a valid CNPJ.");
        const registry = await (
          deps.companyRegistry ??
          new FallbackRegistry(new BrasilApiRegistry(), new ReceitaWsRegistry())
        )
          .lookup(cnpj)
          .catch(() => {
            throw new ORPCError("SERVICE_UNAVAILABLE", {
              message: "The company registry is unavailable. Try again.",
            });
          });
        if (!registry) throw refuse("No company found for this CNPJ.");
        const updated = await setAccountRegistry(deps.prisma, spaceId, input.id, cnpj, registry);
        if (!updated) throw refuse("Account not found.");
        await deps.accountEvents.notify(spaceId);
        return toAccountDetailDto(updated, new Date());
      }),
      setLocation: authed.accounts.setLocation.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const { id, postalCode, ...typed } = input;
        const code = postalCode ? normalizePostalCode(postalCode) : null;
        if (postalCode && !code) throw refuse("Enter a valid CEP with 8 digits.");
        // Whatever the person saves is theirs: the address and the point a lookup found are kept only while the
        // CEP is the same one the lookup answered for.
        const before = await getAccountDetailRow(deps.prisma, spaceId, id);
        if (!before) throw refuse("Account not found.");
        const kept = AccountLocationSchema.safeParse(before.location).data;
        const samePlace = kept?.postalCode === code;
        const location = AccountLocationSchema.parse({
          ...Object.fromEntries(Object.entries(typed).filter(([, value]) => value)),
          ...(code ? { postalCode: code } : {}),
          ...(samePlace && kept?.latitude !== undefined && kept?.longitude !== undefined
            ? { latitude: kept.latitude, longitude: kept.longitude }
            : {}),
          source: "manual",
        });
        const hasAnything = Object.keys(location).some(
          (key) => key !== "country" && key !== "source",
        );
        const updated = await setAccountLocation(
          deps.prisma,
          spaceId,
          id,
          hasAnything ? location : null,
        );
        if (!updated) throw refuse("Account not found.");
        await deps.accountEvents.notify(spaceId);
        return toAccountDetailDto(updated, new Date());
      }),
      lookupLocation: authed.accounts.lookupLocation.handler(async ({ context, input }) => {
        const row = await getAccountDetailRow(deps.prisma, context.actor.spaceId, input.id);
        if (!row) throw refuse("Account not found.");
        const code = normalizePostalCode(input.postalCode);
        if (!code) throw refuse("Enter a valid CEP with 8 digits.");
        const found = await (deps.postalCodes ?? defaultPostalCodes()).lookup(code).catch(() => {
          throw new ORPCError("SERVICE_UNAVAILABLE", {
            message: "The postal code service is unavailable. Try again.",
          });
        });
        if (!found) return null;
        // What is already on the account stays; the CEP only fills what is empty.
        const kept = AccountLocationSchema.safeParse(row.location).data ?? null;
        return mergeLocation(kept, { ...found, source: kept ? kept.source : "postal_code" });
      }),
      clearRegistry: authed.accounts.clearRegistry.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const updated = await clearAccountRegistry(deps.prisma, spaceId, input.id);
        if (!updated) throw refuse("Account not found.");
        await deps.accountEvents.notify(spaceId);
        return toAccountDetailDto(updated, new Date());
      }),
      markInCrm: authed.accounts.markInCrm.handler(async ({ context, input }) => {
        const { spaceId } = context.actor;
        const row = await markAccountInCrm(deps.prisma, spaceId, input);
        if (!row) throw refuse("Account not found.");
        await deps.accountEvents.notify(spaceId);
        return toAccountDetailDto(row, new Date());
      }),
      create: authed.accounts.create.handler(async ({ context, input }) => {
        const result = await createAccount(deps.prisma, context.actor.spaceId, input, {
          createdByUserId: context.actor.userId,
          assignedUserId: input.assignedUserId ?? context.actor.userId,
        });
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      transfer: authed.accounts.transfer.handler(async ({ context, input }) => {
        const result = await transferAccount(
          deps.prisma,
          context.actor.spaceId,
          input,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        const row = await getAccountDetailRow(deps.prisma, context.actor.spaceId, input.id);
        return toAccountDetailDto(row ?? (result.value as never), new Date());
      }),
      update: authed.accounts.update.handler(async ({ context, input }) => {
        const result = await updateAccount(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      move: authed.accounts.move.handler(async ({ context, input }) => {
        const previousStage =
          input.stage === NO_SHOW_STAGE
            ? (
                await deps.prisma.targetAccount.findFirst({
                  where: { id: input.id, spaceId: context.actor.spaceId },
                  select: { stage: true },
                })
              )?.stage
            : undefined;
        const result = await updateAccount(deps.prisma, context.actor.spaceId, {
          id: input.id,
          stage: input.stage,
        });
        if (!result.ok) throw refuse(result.error);
        // G35: Moving an account into NoShow automatically proposes a NoShow follow-up sequence
        // (idempotent, spaceId-scoped, never auto-sent). All other stage moves remain manual.
        if (input.stage === NO_SHOW_STAGE && previousStage !== NO_SHOW_STAGE) {
          await ensureNoShowFollowUpSequence(deps.prisma, context.actor.spaceId, {
            accountId: input.id,
            userId: context.actor.userId,
          }).catch(() => undefined);
        }
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      win: authed.accounts.win.handler(async ({ context, input }) => {
        const result = await setAccountWon(deps.prisma, context.actor.spaceId, input.id, input.won);
        if (!result.ok) throw refuse(result.error);
        // What the workspace learns from its wins is the system's to keep; a failure here never undoes the win.
        await syncIdealCompanies(deps, context.actor);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      setNextStep: authed.accounts.setNextStep.handler(async ({ context, input }) => {
        const result = await setAccountNextStep(deps.prisma, context.actor.spaceId, {
          id: input.id,
          ...(input.nextStepAt !== undefined
            ? { nextStepAt: input.nextStepAt ? new Date(input.nextStepAt) : null }
            : {}),
          ...(input.nextStepNote !== undefined ? { nextStepNote: input.nextStepNote } : {}),
        });
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      archive: authed.accounts.archive.handler(async ({ context, input }) => {
        const result = await setAccountArchived(deps.prisma, context.actor.spaceId, input.id, true);
        if (!result.ok) throw refuse(result.error);
        // An archived company is out of what the workspace learns from.
        if (result.value.wonAt) await syncIdealCompanies(deps, context.actor);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      restore: authed.accounts.restore.handler(async ({ context, input }) => {
        const result = await setAccountArchived(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          false,
        );
        if (!result.ok) throw refuse(result.error);
        if (result.value.wonAt) await syncIdealCompanies(deps, context.actor);
        await deps.accountEvents.notify(context.actor.spaceId);
        return accountDto(result.value);
      }),
      previewImport: authed.accounts.previewImport.handler(async ({ context, input }) => {
        return previewImportAccounts(deps.prisma, context.actor.spaceId, input.rows);
      }),
      import: authed.accounts.import.handler(async ({ context, input }) => {
        const result = await importAccounts(deps.prisma, context.actor.spaceId, input.rows, {
          createdByUserId: context.actor.userId,
        });
        if (result.created > 0 || result.contactsCreated > 0) {
          await deps.accountEvents.notify(context.actor.spaceId);
        }
        return result;
      }),
      subscribe: authed.accounts.subscribe.handler(async function* ({ context }) {
        const spaceId = context.actor.spaceId;
        const follow = deps.accountEvents.follow(spaceId, context.signal);
        // The signals are transient, so a heartbeat stands in for liveness and gives the client
        // a periodic catch-up reload if a push was missed.
        let pending: Promise<IteratorResult<AccountEvent>> | undefined;
        let authorizedAt = Date.now();
        const assertStillAuthorized = async () => {
          if (!context.stillAuthorized || Date.now() - authorizedAt < SESSION_RECHECK_MS) return;
          if (!(await context.stillAuthorized())) throw new ORPCError("UNAUTHORIZED");
          authorizedAt = Date.now();
        };
        try {
          while (!context.signal?.aborted) {
            pending ??= follow.next();
            let timer: ReturnType<typeof setTimeout> | undefined;
            const next = await Promise.race([
              pending,
              new Promise<"silent">((resolve) => {
                timer = setTimeout(() => resolve("silent"), HEARTBEAT_MS);
              }),
            ]).finally(() => clearTimeout(timer));
            await assertStillAuthorized();
            if (next === "silent") {
              yield { spaceId, createdAt: new Date().toISOString(), kind: "heartbeat" as const };
              continue;
            }
            pending = undefined;
            if (next.done) return;
            yield next.value;
          }
        } finally {
          void follow.return(undefined).catch(() => {});
        }
      }),
    },
    signals: {
      list: authed.signals.list.handler(async ({ context, input }) => {
        const rows = await listSignalRows(deps.prisma, context.actor.spaceId, input.accountId);
        const now = new Date();
        return rows.map((row) => toSignalDto(row, now));
      }),
      remove: authed.signals.remove.handler(async ({ context, input }) => {
        const result = await deleteSignal(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return { ok: true as const };
      }),
    },
    interactions: {
      list: authed.interactions.list.handler(async ({ context, input }) => {
        const rows = await listInteractionRows(
          deps.prisma,
          context.actor.spaceId,
          input.accountId,
          context.actor.userId,
        );
        return rows.map(toInteractionDto);
      }),
      create: authed.interactions.create.handler(async ({ context, input }) => {
        const result = await createInteraction(deps.prisma, context.actor.spaceId, input, {
          createdByUserId: context.actor.userId,
          origin: "manual",
        });
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return toInteractionDto(result.value);
      }),
      flip: authed.interactions.flip.handler(async ({ context, input }) => {
        const result = await flipBridgedInteraction(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return toInteractionDto(result.value);
      }),
      threadStates: authed.interactions.threadStates.handler(({ context, input }) =>
        listInboxThreadStates(deps.prisma, context.actor.spaceId, input?.accountId),
      ),
      markThreadRead: authed.interactions.markThreadRead.handler(async ({ context, input }) => {
        const result = await markInboxThreadRead(
          deps.prisma,
          context.actor.spaceId,
          context.actor.userId,
          input,
        );
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return result.value;
      }),
      assignThread: authed.interactions.assignThread.handler(async ({ context, input }) => {
        const result = await assignInboxThread(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return result.value;
      }),
      sendReply: authed.interactions.sendReply.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        const account = await deps.prisma.targetAccount.findFirst({
          where: { id: input.accountId, spaceId },
          select: { id: true, name: true, archivedAt: true },
        });
        if (!account) throw refuse("Account not found.");
        if (account.archivedAt) throw refuse("Account is archived.");

        const contactId = input.contactId?.trim() || null;
        const contact = contactId
          ? await deps.prisma.targetContact.findFirst({
              where: { id: contactId, accountId: input.accountId, spaceId },
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                linkedinUrl: true,
                handles: {
                  select: { kind: true, value: true },
                  orderBy: { position: "asc" },
                },
              },
            })
          : null;
        if (contactId && !contact) throw refuse("Contact not found on this account.");

        const handleKind =
          input.channel === "email" ? "email" : input.channel === "linkedin" ? "linkedin" : "phone";
        const primaryAddress =
          input.channel === "email"
            ? contact?.email
            : input.channel === "linkedin"
              ? contact?.linkedinUrl
              : contact?.phone;
        const extraHandle = (contact?.handles ?? []).find((h) => h.kind === handleKind)?.value;
        const targetAddress =
          input.address?.trim() || primaryAddress?.trim() || extraHandle?.trim() || null;

        if (!targetAddress) {
          throw refuse(
            input.channel === "email"
              ? "Contact does not have an email address."
              : input.channel === "whatsapp"
                ? "Contact does not have a phone number."
                : "Contact does not have a LinkedIn profile.",
          );
        }

        if (!deps.outboundSender) {
          throw refuse("No sender account connected for this channel.");
        }

        try {
          await deps.outboundSender.send({
            channel: input.channel,
            ...(input.channel === "linkedin" ? { linkedinKind: "message" } : {}),
            spaceId,
            senderUserId: userId,
            accountId: input.accountId,
            contactId: contact?.id ?? null,
            to: {
              name: contact?.name ?? account.name,
              email: input.channel === "email" ? targetAddress : (contact?.email ?? null),
              phone: input.channel === "whatsapp" ? targetAddress : (contact?.phone ?? null),
              linkedinUrl:
                input.channel === "linkedin" ? targetAddress : (contact?.linkedinUrl ?? null),
            },
            subject:
              input.channel === "email" ? input.subject?.trim() || `Re: ${account.name}` : null,
            body: input.body.trim(),
          });
        } catch (error) {
          if (error instanceof SequenceSendRefused) {
            if (error.reason === "no_sender_account") {
              if (
                input.channel !== "email" &&
                typeof deps.prisma.senderAccount?.updateMany === "function"
              ) {
                await markMatrixAccountAttention(deps.prisma, spaceId, userId, input.channel);
              }
              throw refuse("No sender account connected for this channel.");
            }
            throw refuse(error.message);
          }
          throw error;
        }

        const created = await createInteraction(
          deps.prisma,
          spaceId,
          {
            accountId: input.accountId,
            ...(contact ? { contactId: contact.id } : {}),
            kind: input.channel === "email" ? "email_sent" : "message_sent",
            channel: input.channel,
            address: targetAddress,
            note: input.body.trim().slice(0, INTERACTION_NOTE_MAX_LENGTH),
          },
          {
            createdByUserId: userId,
            origin: "manual",
            trustAddress: true,
          },
        );
        if (!created.ok) throw refuse(created.error);

        if (typeof deps.prisma.inboxThreadState?.upsert === "function") {
          await markInboxThreadRead(deps.prisma, spaceId, userId, {
            accountId: input.accountId,
            contactId: contact?.id ?? null,
            channel: input.channel,
            read: true,
          }).catch(() => undefined);
        }

        await deps.accountEvents.notify(spaceId);
        return toInteractionDto(created.value);
      }),
      acceptCallNote: authed.interactions.acceptCallNote.handler(async ({ context, input }) => {
        const { actor } = context;
        const visible = await deps.prisma.targetInteraction.findFirst({
          where: {
            id: input.interactionId,
            spaceId: actor.spaceId,
            ...interactionVisibleTo(actor.userId),
          },
          select: { id: true },
        });
        if (!visible) throw refuse("Interaction not found.");
        const user = await deps.prisma.user.findUnique({
          where: { id: actor.userId },
          select: { name: true },
        });
        const result = await acceptCallAnalysisNote(
          deps.prisma,
          actor.spaceId,
          input.interactionId,
          { userId: actor.userId, name: user?.name ?? "" },
          input.body,
        );
        if (!result.ok) throw refuse(result.error);
        const reader = {
          userId: actor.userId,
          admin: await isSpaceOwner(deps.prisma, actor),
        };
        await deps.accountEvents.notify(actor.spaceId);
        return {
          analysis: toCallAnalysisDto(result.value.analysis),
          note: toAccountNoteDto(result.value.note, reader),
        };
      }),
      discardCallNote: authed.interactions.discardCallNote.handler(async ({ context, input }) => {
        const { actor } = context;
        const visible = await deps.prisma.targetInteraction.findFirst({
          where: {
            id: input.interactionId,
            spaceId: actor.spaceId,
            ...interactionVisibleTo(actor.userId),
          },
          select: { id: true },
        });
        if (!visible) throw refuse("Interaction not found.");
        const result = await discardCallAnalysisNote(
          deps.prisma,
          actor.spaceId,
          input.interactionId,
        );
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(actor.spaceId);
        return toCallAnalysisDto(result.value);
      }),
      reprocessCallAnalysis: authed.interactions.reprocessCallAnalysis.handler(
        async ({ context, input }) => {
          const { actor } = context;
          const row = await deps.prisma.targetInteraction.findFirst({
            where: {
              id: input.interactionId,
              spaceId: actor.spaceId,
              ...interactionVisibleTo(actor.userId),
            },
            select: {
              id: true,
              accountId: true,
              mediaUrl: true,
              mediaType: true,
            },
          });
          if (!row) throw refuse("Interaction not found.");
          const hasAudio = Boolean(row.mediaUrl && row.mediaType?.startsWith("audio/"));
          const analysis = await enqueueCallAnalysis(deps.prisma, {
            spaceId: actor.spaceId,
            accountId: row.accountId,
            interactionId: row.id,
            audioRef: hasAudio ? row.mediaUrl : null,
            requestedByUserId: actor.userId,
            forceReprocess: true,
          });
          if (hasAudio) {
            await deps.jobs.enqueue(callAnalyzeJob(row.id));
          }
          await deps.accountEvents.notify(actor.spaceId);
          return toCallAnalysisDto(analysis);
        },
      ),
      queueCallFollowUp: authed.interactions.queueCallFollowUp.handler(
        async ({ context, input }) => {
          const { actor } = context;
          const row = await deps.prisma.targetInteraction.findFirst({
            where: {
              id: input.interactionId,
              spaceId: actor.spaceId,
              ...interactionVisibleTo(actor.userId),
            },
            include: {
              account: {
                select: {
                  id: true,
                  name: true,
                  archivedAt: true,
                  assignedUserId: true,
                  createdByUserId: true,
                },
              },
              contact: { select: { id: true, email: true, phone: true, linkedinUrl: true } },
              callAnalysis: true,
            },
          });
          if (!row?.callAnalysis) throw refuse("Call summary not found.");
          if (row.account.archivedAt) throw refuse("Account is archived.");
          const analysisDto = toCallAnalysisDto(row.callAnalysis);
          const draftBody = (input.body ?? analysisDto.followUpDraft?.body ?? "").trim();
          if (!draftBody) throw refuse("There is no follow-up draft to queue.");
          const channel = input.channel ?? analysisDto.followUpDraft?.channel ?? "whatsapp";
          const subject =
            channel === "email"
              ? (input.subject ?? analysisDto.followUpDraft?.subject ?? null)
              : null;

          const proposal = await createCallFollowUpProposal(deps.prisma, {
            spaceId: actor.spaceId,
            accountId: row.accountId,
            accountName: row.account.name,
            interactionId: row.id,
            contact: row.contact,
            draft: { channel, subject, body: draftBody },
            createdByUserId:
              row.account.assignedUserId ?? row.account.createdByUserId ?? actor.userId,
          });
          if (!proposal.ok) throw refuse(proposal.error);

          const refreshed = await deps.prisma.interactionCallAnalysis.findFirst({
            where: { interactionId: row.id, spaceId: actor.spaceId },
          });
          await deps.accountEvents.notify(actor.spaceId);
          return {
            analysis: toCallAnalysisDto(refreshed ?? row.callAnalysis),
            sequenceId: proposal.sequenceId,
          };
        },
      ),
    },
    replies: {
      list: authed.replies.list.handler(async ({ context, input }) => {
        const { items, unread } = await listReplyNotices(deps.prisma, context.actor, {
          ...(input?.unreadOnly ? { unreadOnly: true } : {}),
          ...(input?.before ? { before: new Date(input.before) } : {}),
        });
        return {
          unread,
          items: items.map((notice) => ({
            id: notice.id,
            accountId: notice.accountId,
            accountName: notice.account.name,
            contactId: notice.contactId,
            contactName: notice.contact?.name ?? null,
            channel: (notice.interaction.channel ?? null) as Interaction["channel"],
            call: notice.interaction.kind === "call",
            audio: notice.interaction.mediaType?.startsWith("audio/") ?? false,
            preview: notice.interaction.note ? notice.interaction.note.slice(0, 140) : null,
            createdAt: notice.createdAt.toISOString(),
            read: notice.readAt !== null,
          })),
        };
      }),
      read: authed.replies.read.handler(async ({ context, input }) => {
        await readReplyNotices(deps.prisma, context.actor, input.ids);
        return { ok: true as const };
      }),
      watching: authed.replies.watching.handler(async ({ context, input }) =>
        contactWatching(deps.prisma, context.actor, input.accountId),
      ),
      watch: authed.replies.watch.handler(async ({ context, input }) => {
        const saved = await setContactWatch(
          deps.prisma,
          context.actor,
          input.contactId,
          input.watching,
        );
        if (!saved) throw refuse("Contact not found.");
        return input;
      }),
    },
    contacts: {
      list: authed.contacts.list.handler(async ({ context, input }) => {
        const rows = await listContactRows(
          deps.prisma,
          context.actor.spaceId,
          input.accountId,
          CONTACT_LIST_LIMIT,
        );
        // Contacts a bot added have no picture yet; asking now fills them in for the next look.
        void ensureContactPhotos(deps, context.actor.spaceId, rows);
        return rows.map(toContactDto);
      }),
      create: authed.contacts.create.handler(async ({ context, input }) => {
        const result = await createContact(deps.prisma, context.actor.spaceId, input, {
          createdByUserId: context.actor.userId,
        });
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        void ensureContactPhotos(deps, context.actor.spaceId, [result.value]);
        return toContactDto(result.value);
      }),
      update: authed.contacts.update.handler(async ({ context, input }) => {
        const result = await updateContact(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        void ensureContactPhotos(deps, context.actor.spaceId, [result.value]);
        return toContactDto(result.value);
      }),
      decide: authed.contacts.decide.handler(async ({ context, input }) => {
        const result = await decideContact(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return toContactDto(result.value);
      }),
      addHandle: authed.contacts.addHandle.handler(async ({ context, input }) => {
        const result = await addContactHandle(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        void ensureContactPhotos(deps, context.actor.spaceId, [result.value]);
        return toContactDto(result.value);
      }),
      removeHandle: authed.contacts.removeHandle.handler(async ({ context, input }) => {
        const result = await removeContactHandle(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(context.actor.spaceId);
        return toContactDto(result.value);
      }),
      delete: authed.contacts.delete.handler(async ({ context, input }) => {
        const result = await deleteContacts(deps.prisma, context.actor.spaceId, input.ids);
        await deps.accountEvents.notify(context.actor.spaceId);
        return result;
      }),
    },
  };
}
