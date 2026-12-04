import type { ConnectorTool } from "@althius/adapter-kit";
import {
  AskConfirm,
  AskForm,
  AskPlan,
  askFormFieldProblem,
  CANCEL_ACTION_ID,
  CONFIRM_ACTION_ID,
  PLAN_APPROVE_ACTION_ID,
  PLAN_STOP_ACTION_ID,
} from "@althius/contracts";

/**
 * The plan-approval, confirm and form cards, ported from OpenBot (plan-approval.ts and the
 * confirm/form UI blocks). Each one pauses the run like `ask_user` and resumes it with the
 * person's answer.
 */
export const UI_ASK_TOOL_NAMES = ["propose_plan", "ask_confirm", "ask_form"] as const;
export type UiAskToolName = (typeof UI_ASK_TOOL_NAMES)[number];

export function isUiAskTool(name: string): name is UiAskToolName {
  return (UI_ASK_TOOL_NAMES as readonly string[]).includes(name);
}

export const UI_ASK_TOOL_DEFINITIONS: ConnectorTool[] = [
  {
    name: "propose_plan",
    description:
      "Show the person your plan for a long or consequential job as a card with Approve and Stop, then wait. Use it when the job has three or more steps that send messages, spend credits or change many records, or when the person asked to see a plan first. Not for quick or read-only requests: just do those. After `Selected choice plan-approve`, do the whole plan without asking again and tick it off with plan_set. After `Selected choice plan-stop`, do not start any step: say in one short line that you stopped, and wait for their next message.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          maxLength: 240,
          description: "One line: what the plan gets done.",
        },
        steps: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 200 },
          minItems: 2,
          maxItems: 12,
          description: "The steps, in order, a short sentence each.",
        },
      },
      required: ["title", "steps"],
    },
  },
  {
    name: "ask_confirm",
    description:
      "Ask the person to confirm one consequential action before you do it, showing what will happen, then wait. Use it for a single send, delete or spend that they did not clearly ask for. Not when the tool asks for approval on its own. Set danger for deleting data or spending credits. After `Selected choice confirm`, do it; after `Selected choice cancel`, do not, and say so in one short line.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          maxLength: 240,
          description: "The question, such as Send this e-mail to Ana?",
        },
        fields: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              label: { type: "string", maxLength: 80 },
              value: { type: "string", maxLength: 2000 },
            },
            required: ["label", "value"],
          },
          description: "Key facts, such as To, Subject or Cost.",
        },
        preview: {
          type: "string",
          maxLength: 8000,
          description: "What will go out, such as the message text.",
        },
        danger: { type: "boolean" },
      },
      required: ["title"],
    },
  },
  {
    name: "ask_form",
    description:
      "Ask for several details at once with a short form, then wait. Use it when you need three or more details from the person, such as a new contact or the data for a proposal. Fill in what you already know as value, so they only check it. Field kinds: text, textarea, select or segmented (both need options), date (YYYY-MM-DD). Never ask for passwords, codes or keys here; use request_secret. The answer comes back as `Label: value` lines.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", maxLength: 240 },
        fields: {
          type: "array",
          minItems: 1,
          maxItems: 12,
          items: {
            type: "object",
            properties: {
              id: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,64}$" },
              kind: { type: "string", enum: ["text", "textarea", "select", "segmented", "date"] },
              label: { type: "string", maxLength: 80 },
              required: { type: "boolean" },
              placeholder: { type: "string", maxLength: 120 },
              options: { type: "array", items: { type: "string", maxLength: 80 }, maxItems: 20 },
              value: { type: "string", maxLength: 2000 },
            },
            required: ["id", "kind", "label"],
          },
        },
        submit: {
          type: "string",
          maxLength: 40,
          description: "The button label; defaults to Send.",
        },
      },
      required: ["title", "fields"],
    },
  },
];

export interface UiAsk {
  text: string;
  actions?: Array<{ id: string; label: string }>;
  plan?: AskPlan;
  confirm?: AskConfirm;
  form?: AskForm;
}

function title(raw: unknown, fallback: string): string {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 240) : "";
  return text || fallback;
}

/** The card a call to one of these tools shows. Throws on a call the card cannot show. */
export function uiAskFor(name: UiAskToolName, args: Record<string, unknown>): UiAsk {
  if (name === "propose_plan") {
    const plan = AskPlan.safeParse({
      items: Array.isArray(args.steps)
        ? args.steps.map((step) => String(step).replace(/\s+/g, " ").trim()).filter(Boolean)
        : [],
    });
    if (!plan.success || plan.data.items.length < 2)
      throw new Error("propose_plan needs two to twelve short steps");
    return {
      text: title(args.title, "Here is the plan"),
      plan: plan.data,
      actions: [
        { id: PLAN_APPROVE_ACTION_ID, label: "Approve" },
        { id: PLAN_STOP_ACTION_ID, label: "Stop" },
      ],
    };
  }
  if (name === "ask_confirm") {
    const confirm = AskConfirm.safeParse({
      ...(args.danger === true ? { danger: true } : {}),
      ...(Array.isArray(args.fields) && args.fields.length ? { fields: args.fields } : {}),
      ...(typeof args.preview === "string" && args.preview.trim()
        ? { preview: args.preview.trim() }
        : {}),
    });
    if (!confirm.success) throw new Error("ask_confirm fields need a label and a value each");
    return {
      text: title(args.title, "Confirm?"),
      confirm: confirm.data,
      actions: [
        { id: CONFIRM_ACTION_ID, label: "Confirm" },
        { id: CANCEL_ACTION_ID, label: "Cancel" },
      ],
    };
  }
  const form = AskForm.safeParse({
    fields: args.fields,
    ...(typeof args.submit === "string" && args.submit.trim()
      ? { submit: args.submit.trim() }
      : {}),
  });
  if (!form.success)
    throw new Error("ask_form needs one to twelve fields with an id, a kind and a label");
  const ids = new Set<string>();
  for (const field of form.data.fields) {
    if (ids.has(field.id)) throw new Error(`ask_form field ids must be unique: ${field.id}`);
    ids.add(field.id);
    const problem = askFormFieldProblem(field);
    if (problem) throw new Error(`ask_form ${problem}`);
  }
  return { text: title(args.title, "A few details"), form: form.data };
}

/** The same card with every text it shows passed through `redact`. */
export function redactUiAsk<T extends Partial<UiAsk>>(ask: T, redact: (text: string) => string): T {
  return {
    ...ask,
    ...(ask.plan ? { plan: { items: ask.plan.items.map(redact) } } : {}),
    ...(ask.confirm
      ? {
          confirm: {
            ...ask.confirm,
            ...(ask.confirm.fields
              ? {
                  fields: ask.confirm.fields.map((field) => ({
                    label: redact(field.label),
                    value: redact(field.value),
                  })),
                }
              : {}),
            ...(ask.confirm.preview !== undefined ? { preview: redact(ask.confirm.preview) } : {}),
          },
        }
      : {}),
    ...(ask.form
      ? {
          form: {
            ...ask.form,
            fields: ask.form.fields.map((field) => ({
              ...field,
              label: redact(field.label),
              ...(field.value !== undefined ? { value: redact(field.value) } : {}),
              ...(field.placeholder !== undefined
                ? { placeholder: redact(field.placeholder) }
                : {}),
              ...(field.options ? { options: field.options.map(redact) } : {}),
            })),
          },
        }
      : {}),
  };
}
