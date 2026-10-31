import { z } from "zod";

const Id = z.string().min(1).max(200);

export const SEQUENCE_CHANNELS = ["email", "linkedin", "whatsapp"] as const;
export const SequenceChannelSchema = z.enum(SEQUENCE_CHANNELS);
export type SequenceChannel = z.infer<typeof SequenceChannelSchema>;

/** Proposed waits for a person's approval; paused and ended keep their history. */
export const SEQUENCE_STATUSES = ["proposed", "active", "paused", "ended"] as const;
export const SequenceStatusSchema = z.enum(SEQUENCE_STATUSES);
export type SequenceStatus = z.infer<typeof SequenceStatusSchema>;

/** An account has at most one of these at a time. */
export const LIVE_SEQUENCE_STATUSES = ["proposed", "active", "paused"] as const;

export const SEQUENCE_MAX_STEPS = 20;
export const SEQUENCE_NAME_MAX_LENGTH = 120;
export const SEQUENCE_STEP_BODY_MAX_LENGTH = 5000;

export const SequenceStepInput = z
  .object({
    channel: SequenceChannelSchema,
    contactId: Id.optional(),
    /** Business days after the step before it. */
    delayDays: z.number().int().min(0).max(60).default(0),
    title: z.string().trim().min(1).max(120),
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().min(1).max(SEQUENCE_STEP_BODY_MAX_LENGTH),
  })
  .refine((step) => step.channel !== "email" || Boolean(step.subject), {
    message: "An e-mail step needs a subject",
    path: ["subject"],
  });
export type SequenceStepInput = z.input<typeof SequenceStepInput>;

export const CreateSequenceInput = z.object({
  accountId: Id,
  name: z.string().trim().min(1).max(SEQUENCE_NAME_MAX_LENGTH),
  steps: z.array(SequenceStepInput).min(1).max(SEQUENCE_MAX_STEPS),
});
export type CreateSequenceInput = z.input<typeof CreateSequenceInput>;

export const SequenceStepSchema = z.object({
  id: Id,
  order: z.number().int().positive(),
  channel: SequenceChannelSchema,
  contactId: Id.nullable(),
  delayDays: z.number().int().nonnegative(),
  title: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  status: z.enum(["pending", "sent", "skipped"]),
  sentAt: z.string().nullable(),
});
export type SequenceStep = z.infer<typeof SequenceStepSchema>;

export const SequenceSchema = z.object({
  id: Id,
  accountId: Id,
  accountName: z.string(),
  name: z.string(),
  status: SequenceStatusSchema,
  /** manual, account_archived. */
  pauseReason: z.string().nullable(),
  /** manual, rejected. */
  endedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
  steps: z.array(SequenceStepSchema),
});
export type Sequence = z.infer<typeof SequenceSchema>;

export const ListSequencesInput = z.object({
  accountId: Id.optional(),
  status: SequenceStatusSchema.optional(),
});
export type ListSequencesInput = z.infer<typeof ListSequencesInput>;

export const SequenceIdInput = z.object({ id: Id });
export type SequenceIdInput = z.infer<typeof SequenceIdInput>;
