import { z } from "zod";

/**
 * Cards the bot can put in chat besides plain options, ported from OpenBot's UI blocks
 * (packages/contracts/src/ui-blocks.ts): a plan to approve, an action to confirm, and a short
 * form. They ride on the existing `ask` block, so answering, waiting and resuming work as for
 * `ask_user`.
 */

export const PLAN_APPROVE_ACTION_ID = "plan-approve";
export const PLAN_STOP_ACTION_ID = "plan-stop";
export const CONFIRM_ACTION_ID = "confirm";
export const CANCEL_ACTION_ID = "cancel";

export const ASK_UI_LIMITS = {
  planItems: 12,
  planItem: 200,
  confirmFields: 8,
  formFields: 12,
  label: 80,
  placeholder: 120,
  options: 20,
  fieldValue: 2_000,
  preview: 8_000,
  submit: 40,
} as const;

export const AskPlan = z.object({
  items: z.array(z.string().min(1).max(ASK_UI_LIMITS.planItem)).min(1).max(ASK_UI_LIMITS.planItems),
});
export type AskPlan = z.infer<typeof AskPlan>;

export const AskConfirm = z.object({
  /** A destructive or costly action: the confirm button is red. */
  danger: z.boolean().optional(),
  fields: z
    .array(
      z.object({
        label: z.string().min(1).max(ASK_UI_LIMITS.label),
        value: z.string().max(ASK_UI_LIMITS.fieldValue),
      }),
    )
    .max(ASK_UI_LIMITS.confirmFields)
    .optional(),
  /** What will go out, such as the text of a message. */
  preview: z.string().max(ASK_UI_LIMITS.preview).optional(),
});
export type AskConfirm = z.infer<typeof AskConfirm>;

export const ASK_FORM_FIELD_KINDS = ["text", "textarea", "select", "segmented", "date"] as const;
export const AskFormField = z.object({
  id: z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/),
  kind: z.enum(ASK_FORM_FIELD_KINDS),
  label: z.string().min(1).max(ASK_UI_LIMITS.label),
  required: z.boolean().optional(),
  placeholder: z.string().max(ASK_UI_LIMITS.placeholder).optional(),
  options: z
    .array(z.string().min(1).max(ASK_UI_LIMITS.label))
    .max(ASK_UI_LIMITS.options)
    .optional(),
  /** A value filled in already, which the person can change. */
  value: z.string().max(ASK_UI_LIMITS.fieldValue).optional(),
});
export type AskFormField = z.infer<typeof AskFormField>;

export const AskForm = z.object({
  fields: z.array(AskFormField).min(1).max(ASK_UI_LIMITS.formFields),
  submit: z.string().min(1).max(ASK_UI_LIMITS.submit).optional(),
});
export type AskForm = z.infer<typeof AskForm>;

/** A field with options must offer them, and only those fields may. */
export function askFormFieldProblem(field: AskFormField): string | undefined {
  const choice = field.kind === "select" || field.kind === "segmented";
  if (choice && !field.options?.length) return `${field.id}: ${field.kind} needs options`;
  if (!choice && field.options?.length) return `${field.id}: only select or segmented take options`;
  if (field.kind === "segmented" && (field.options?.length ?? 0) > 6)
    return `${field.id}: segmented takes up to 6 options`;
  return undefined;
}

/** The required fields left empty, by id. */
export function missingFormFields(form: AskForm, values: Record<string, string>): string[] {
  return form.fields
    .filter((field) => field.required && !(values[field.id] ?? "").trim())
    .map((field) => field.id);
}

/** What a filled form sends back: one "Label: value" line per filled field, in form order. */
export function formAnswerText(form: AskForm, values: Record<string, string>): string {
  return form.fields
    .flatMap((field) => {
      const value = (values[field.id] ?? "").trim();
      return value ? [`${field.label}: ${value.replace(/\s*\n\s*/g, " / ")}`] : [];
    })
    .join("\n");
}
