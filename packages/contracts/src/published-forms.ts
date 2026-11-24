import { z } from "zod";
import { Id } from "./ids.js";

export const PUBLISHED_FORM_STATUS = ["live", "unpublished"] as const;
export const PublishedFormStatusSchema = z.enum(PUBLISHED_FORM_STATUS);
export type PublishedFormStatus = z.infer<typeof PublishedFormStatusSchema>;

export const PUBLISHED_FORM_FIELD_TYPES = ["text", "email", "tel", "textarea"] as const;
export const PublishedFormFieldTypeSchema = z.enum(PUBLISHED_FORM_FIELD_TYPES);
export type PublishedFormFieldType = z.infer<typeof PublishedFormFieldTypeSchema>;

export const PublishedFormFieldSchema = z.object({
  id: z.string().trim().min(1).max(80),
  key: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  type: PublishedFormFieldTypeSchema,
  required: z.boolean().default(false),
  placeholder: z.string().trim().max(160).optional(),
});
export type PublishedFormField = z.infer<typeof PublishedFormFieldSchema>;

export const DEFAULT_PUBLISHED_FORM_FIELDS: PublishedFormField[] = [
  { id: "name", key: "name", label: "Nome", type: "text", required: true },
  { id: "email", key: "email", label: "E-mail", type: "email", required: true },
  { id: "company", key: "company", label: "Empresa", type: "text", required: true },
  { id: "phone", key: "phone", label: "Telefone", type: "tel", required: false },
  { id: "role", key: "role", label: "Cargo", type: "text", required: false },
  { id: "message", key: "message", label: "Mensagem", type: "textarea", required: false },
];

export const PublishedFormSchema = z.object({
  id: Id,
  spaceId: Id,
  pageId: Id.nullable(),
  slug: z.string().min(16),
  title: z.string().min(1).max(160),
  description: z.string().max(500).nullable(),
  submitLabel: z.string().min(1).max(80),
  successMessage: z.string().min(1).max(300),
  consentLabel: z.string().min(1).max(300),
  privacyText: z.string().max(1000).nullable(),
  fields: z.array(PublishedFormFieldSchema).min(1).max(20),
  status: PublishedFormStatusSchema,
  url: z.string().min(1),
  embedCode: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PublishedForm = z.infer<typeof PublishedFormSchema>;

export const PublishedFormSubmissionStatusSchema = z.enum(["accepted", "spam", "rejected"]);
export type PublishedFormSubmissionStatus = z.infer<typeof PublishedFormSubmissionStatusSchema>;

export const PublishedFormSubmissionSchema = z.object({
  id: Id,
  formId: Id,
  accountId: Id.nullable(),
  contactId: Id.nullable(),
  status: PublishedFormSubmissionStatusSchema,
  reason: z.string().nullable(),
  payload: z.record(z.string(), z.string()),
  createdAt: z.string().datetime(),
  accountName: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
});
export type PublishedFormSubmission = z.infer<typeof PublishedFormSubmissionSchema>;

export const CreatePublishedFormInput = z.object({
  pageId: Id.optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional(),
  submitLabel: z.string().trim().min(1).max(80).optional(),
  successMessage: z.string().trim().min(1).max(300).optional(),
  consentLabel: z.string().trim().min(1).max(300).optional(),
  privacyText: z.string().trim().max(1000).optional(),
  fields: z.array(PublishedFormFieldSchema).min(1).max(20).optional(),
});
export type CreatePublishedFormInput = z.infer<typeof CreatePublishedFormInput>;

export const UpdatePublishedFormInput = CreatePublishedFormInput.extend({
  id: Id,
  status: PublishedFormStatusSchema.optional(),
});
export type UpdatePublishedFormInput = z.infer<typeof UpdatePublishedFormInput>;

export const PublicFormSubmissionInput = z.object({
  values: z.record(z.string(), z.string().max(2000)).default({}),
  consent: z.boolean(),
  honeypot: z.string().max(200).optional(),
  submittedAt: z.number().int().optional(),
});
export type PublicFormSubmissionInput = z.infer<typeof PublicFormSubmissionInput>;

export const PublicFormSubmissionResultSchema = z.object({
  ok: z.boolean(),
  submissionId: Id.optional(),
  message: z.string(),
});
export type PublicFormSubmissionResult = z.infer<typeof PublicFormSubmissionResultSchema>;
