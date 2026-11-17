import { z } from "zod";
import { SequenceScheduleSchema } from "./sequence-schedule.js";

const Id = z.string().min(1).max(200);

export const SEQUENCE_CHANNELS = ["email", "linkedin", "whatsapp"] as const;
export const SequenceChannelSchema = z.enum(SEQUENCE_CHANNELS);
export type SequenceChannel = z.infer<typeof SequenceChannelSchema>;

/**
 * What a LinkedIn step does: a message, a connection request, or a connection request with a note. The last two are
 * sent by hand, since LinkedIn takes neither from a link.
 */
export const LINKEDIN_KINDS = ["message", "connection", "connection_note"] as const;
export const LinkedinKindSchema = z.enum(LINKEDIN_KINDS);
export type LinkedinKind = z.infer<typeof LinkedinKindSchema>;

export const SEQUENCE_CONDITIONS = ["connection_accepted", "replied", "opened"] as const;
export const SequenceConditionSchema = z.enum(SEQUENCE_CONDITIONS);
export type SequenceCondition = z.infer<typeof SequenceConditionSchema>;

export const SEQUENCE_BRANCHES = ["yes", "no"] as const;
export const SequenceBranchSchema = z.enum(SEQUENCE_BRANCHES);
export type SequenceBranch = z.infer<typeof SequenceBranchSchema>;

/** LinkedIn cuts the note of a connection request at 300 characters. */
export const LINKEDIN_NOTE_MAX_LENGTH = 300;

/** Proposed waits for a person's approval; paused and ended keep their history. */
export const SEQUENCE_STATUSES = ["proposed", "active", "paused", "ended"] as const;
export const SequenceStatusSchema = z.enum(SEQUENCE_STATUSES);
export type SequenceStatus = z.infer<typeof SequenceStatusSchema>;

/** The statuses of a sequence that has not ended; an account can have any number of them. */
export const LIVE_SEQUENCE_STATUSES = ["proposed", "active", "paused"] as const;

export const SEQUENCE_MAX_STEPS = 20;
export const SEQUENCE_NAME_MAX_LENGTH = 120;
export const SEQUENCE_STEP_BODY_MAX_LENGTH = 5000;

/** A connection request with no note has no text to write. */
const isPlainConnection = (step: { channel: string; linkedinKind: string }) =>
  step.channel === "linkedin" && step.linkedinKind === "connection";

export const SequenceStepInput = z
  .object({
    channel: SequenceChannelSchema,
    /** Only read for LinkedIn. */
    linkedinKind: LinkedinKindSchema.default("message"),
    contactId: Id.optional(),
    /** Business days after the step before it. */
    delayDays: z.number().int().min(0).max(60).default(0),
    title: z.string().trim().min(1).max(120),
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().max(SEQUENCE_STEP_BODY_MAX_LENGTH),
    condition: SequenceConditionSchema.optional(),
    branch: SequenceBranchSchema.optional(),
  })
  .refine((step) => !step.branch || Boolean(step.condition), {
    message: "A branch needs the question it answers",
    path: ["branch"],
  })
  .refine((step) => step.channel !== "email" || Boolean(step.subject), {
    message: "An e-mail step needs a subject",
    path: ["subject"],
  })
  .refine((step) => step.body !== "" || isPlainConnection(step), {
    message: "A step needs a message",
    path: ["body"],
  })
  .refine(
    (step) =>
      !(step.channel === "linkedin" && step.linkedinKind === "connection_note") ||
      step.body.length <= LINKEDIN_NOTE_MAX_LENGTH,
    {
      message: `A connection note takes up to ${LINKEDIN_NOTE_MAX_LENGTH} characters`,
      path: ["body"],
    },
  );
export type SequenceStepInput = z.input<typeof SequenceStepInput>;

const SequenceStepsInput = z
  .array(SequenceStepInput)
  .min(1)
  .max(SEQUENCE_MAX_STEPS)
  .superRefine((steps, ctx) => {
    if (steps[0]?.condition) {
      ctx.addIssue({
        code: "custom",
        message: "The first step cannot wait on a condition",
        path: [0, "condition"],
      });
    }
    let hasInvite = false;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      if (step.condition === "connection_accepted" && !hasInvite) {
        ctx.addIssue({
          code: "custom",
          message:
            "A connection_accepted condition requires an earlier LinkedIn connection request",
          path: [i, "condition"],
        });
      }
      if (
        step.channel === "linkedin" &&
        (step.linkedinKind === "connection" || step.linkedinKind === "connection_note")
      ) {
        hasInvite = true;
      }
    }
  });

export const CreateSequenceInput = z.object({
  accountId: Id,
  name: z.string().trim().min(1).max(SEQUENCE_NAME_MAX_LENGTH),
  steps: SequenceStepsInput,
});
export type CreateSequenceInput = z.input<typeof CreateSequenceInput>;

/**
 * The name and the steps of a proposed sequence can be edited, and the steps given replace all the old ones. The
 * schedule can be changed on any sequence that has not ended.
 */
export const UpdateSequenceInput = z.object({
  id: Id,
  schedule: SequenceScheduleSchema.optional(),
  name: z.string().trim().min(1).max(SEQUENCE_NAME_MAX_LENGTH).optional(),
  steps: SequenceStepsInput.optional(),
});
export type UpdateSequenceInput = z.input<typeof UpdateSequenceInput>;

export const SequenceStepSchema = z.object({
  id: Id,
  order: z.number().int().positive(),
  channel: SequenceChannelSchema,
  linkedinKind: LinkedinKindSchema,
  contactId: Id.nullable(),
  delayDays: z.number().int().nonnegative(),
  title: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  status: z.enum(["pending", "sent", "skipped"]),
  sentAt: z.string().nullable(),
  /** When it will be sent, given every sequence of the same sender; null while it cannot be planned. */
  scheduledAt: z.string().nullable().optional(),
  /** Why it waits or was pushed later: a code the screen words. */
  waitReason: z.string().nullable().optional(),
  /** What the reason is about, such as a holiday's name or a missing variable. */
  waitDetail: z.string().nullable().optional(),
  condition: SequenceConditionSchema.nullable().optional(),
  branch: SequenceBranchSchema.nullable().optional(),
});
export type SequenceStep = z.infer<typeof SequenceStepSchema>;

/** The next step to go out and when it falls due; only an approved, active sequence has one. */
export const NextStepSchema = z.object({ order: z.number().int().positive(), dueAt: z.string() });
export type NextStep = z.infer<typeof NextStepSchema>;

export const SequenceSchema = z.object({
  id: Id,
  accountId: Id,
  accountName: z.string(),
  /** The account's site, for its logo. */
  accountDomain: z.string().nullable(),
  name: z.string(),
  status: SequenceStatusSchema,
  /** manual, account_archived, replied, sender_lost. */
  pauseReason: z.string().nullable(),
  /** manual, rejected. */
  endedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  nextStep: NextStepSchema.nullable(),
  createdByName: z.string().nullable(),
  /** The workspace user responsible for approving/sending the sequence (or account assignee). */
  ownerName: z.string().nullable().optional(),
  createdAt: z.string(),
  schedule: SequenceScheduleSchema,
  steps: z.array(SequenceStepSchema),
  /** What the person answered to each question of the tree, so the steps of the other answer are left out. */
  outcomes: z.partialRecord(SequenceConditionSchema, SequenceBranchSchema).optional(),
});
export type Sequence = z.infer<typeof SequenceSchema>;

export const ListSequencesInput = z.object({
  accountId: Id.optional(),
  status: SequenceStatusSchema.optional(),
});
export type ListSequencesInput = z.infer<typeof ListSequencesInput>;

/** The step a person sent by hand, to record it as sent. */
export const MarkStepSentInput = z.object({ id: Id, stepId: Id });
export type MarkStepSentInput = z.infer<typeof MarkStepSentInput>;

/** Clears a blocked error state on a pending step so the dispatcher retries it. */
export const RetrySequenceStepInput = z.object({ id: Id, stepId: Id });
export type RetrySequenceStepInput = z.infer<typeof RetrySequenceStepInput>;

/** How a question of the tree turned out: the steps of the other answer are then left out of the sequence. */
export const AnswerSequenceInput = z.object({
  id: Id,
  condition: SequenceConditionSchema,
  outcome: SequenceBranchSchema,
});
export type AnswerSequenceInput = z.infer<typeof AnswerSequenceInput>;

export const SequenceIdInput = z.object({ id: Id });
export type SequenceIdInput = z.infer<typeof SequenceIdInput>;

/** Moves a date forward by working days (Monday to Friday); a weekend start counts as the next working day. */
export function addBusinessDays(fromIso: string, days: number): string {
  const date = new Date(fromIso);
  let left = days;
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date.toISOString();
}

/** The first pending step, due its wait after the last step sent, or after approval for the first one. */
export function nextStepOf(sequence: {
  status: SequenceStatus;
  approvedAt: string | null;
  outcomes?: Partial<Record<SequenceCondition, SequenceBranch>> | undefined;
  steps: {
    order: number;
    delayDays: number;
    status: string;
    sentAt: string | null;
    condition?: SequenceCondition | null | undefined;
    branch?: SequenceBranch | null | undefined;
  }[];
}): NextStep | null {
  if (sequence.status !== "active" || !sequence.approvedAt) return null;
  const ordered = [...sequence.steps].sort((a, b) => a.order - b.order);
  const next = ordered.find((step) => {
    if (step.status !== "pending") return false;
    if (!step.condition) return true;
    const answered = sequence.outcomes?.[step.condition];
    return answered === undefined || answered === (step.branch ?? "yes");
  });
  if (!next) return null;
  const lastSent = ordered.findLast(
    (step) => step.order < next.order && step.status === "sent" && step.sentAt,
  );
  return {
    order: next.order,
    dueAt: addBusinessDays(lastSent?.sentAt ?? sequence.approvedAt, next.delayDays),
  };
}
