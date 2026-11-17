import {
  answerSequence,
  approveSequence,
  createSequence,
  deleteSequence,
  endSequence,
  getSequenceRow,
  listSequenceRows,
  markStepSent,
  pauseSequence,
  previewApproval,
  rejectSequence,
  resumeSequence,
  retrySequenceStep,
  toSequenceDto,
  updateSequence,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { replanAfterChange } from "../sequence-replan.js";
import type { RouterContext } from "./context.js";

/** The sequences planned for accounts. Approving is a person's act: no bot tool reaches it. */
export function targetSequencesRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

  async function changed(spaceId: string) {
    await deps.accountEvents.notify(spaceId);
  }

  /** Plans the sender's agenda again after a change, and answers with the sequence as it now stands. */
  async function planned(spaceId: string, row: Parameters<typeof toSequenceDto>[0]) {
    await replanAfterChange(deps, spaceId, row);
    await changed(spaceId);
    const fresh = await getSequenceRow(deps.prisma, spaceId, row.id);
    return toSequenceDto(fresh ?? row);
  }

  return {
    sequences: {
      list: authed.sequences.list.handler(async ({ context, input }) => {
        const rows = await listSequenceRows(deps.prisma, context.actor.spaceId, input);
        return rows.map(toSequenceDto);
      }),
      create: authed.sequences.create.handler(async ({ context, input }) => {
        const result = await createSequence(deps.prisma, context.actor.spaceId, input, {
          createdByUserId: context.actor.userId,
        });
        if (!result.ok) throw refuse(result.error);
        await changed(context.actor.spaceId);
        return toSequenceDto(result.value);
      }),
      update: authed.sequences.update.handler(async ({ context, input }) => {
        const result = await updateSequence(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      approve: authed.sequences.approve.handler(async ({ context, input }) => {
        let approvedAt = new Date();
        try {
          const preview = await previewApproval(deps.prisma, {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            sequenceId: input.id,
            now: approvedAt,
          });
          if (preview?.startAt && preview.startAt.getTime() > approvedAt.getTime()) {
            approvedAt = preview.startAt;
          }
        } catch {
          // Se previewApproval lançar ou devolver null, aprove normalmente como hoje.
        }
        const result = await approveSequence(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
          approvedAt,
        );
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      reject: authed.sequences.reject.handler(async ({ context, input }) => {
        const result = await rejectSequence(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        await changed(context.actor.spaceId);
        return toSequenceDto(result.value);
      }),
      pause: authed.sequences.pause.handler(async ({ context, input }) => {
        const result = await pauseSequence(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      resume: authed.sequences.resume.handler(async ({ context, input }) => {
        const result = await resumeSequence(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      markStepSent: authed.sequences.markStepSent.handler(async ({ context, input }) => {
        const result = await markStepSent(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          input.stepId,
        );
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      retryStep: authed.sequences.retryStep.handler(async ({ context, input }) => {
        const result = await retrySequenceStep(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          input.stepId,
        );
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      answer: authed.sequences.answer.handler(async ({ context, input }) => {
        const result = await answerSequence(deps.prisma, context.actor.spaceId, input);
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
      delete: authed.sequences.delete.handler(async ({ context, input }) => {
        const result = await deleteSequence(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        await changed(context.actor.spaceId);
        return { ok: true as const };
      }),
      end: authed.sequences.end.handler(async ({ context, input }) => {
        const result = await endSequence(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        return planned(context.actor.spaceId, result.value);
      }),
    },
  };
}
