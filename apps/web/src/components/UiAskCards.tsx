import { ChatMarkdown } from "@althius/chat-ui/web";
import {
  type AskForm,
  type AskFormField,
  CANCEL_ACTION_ID,
  CONFIRM_ACTION_ID,
  formAnswerText,
  missingFormFields,
  PLAN_APPROVE_ACTION_ID,
  PLAN_STOP_ACTION_ID,
} from "@althius/contracts";
import {
  Button,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  SegmentedControl,
  Textarea,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { errorText } from "../lib/user-error";
import type { AskBlock } from "./AskCard";
import { BuiCard } from "./ai/primitives";

/**
 * Plan approval, confirm and form cards, ported from OpenBot's UI blocks (UiConfirmBlock,
 * UiFormBlock and the plan approval question) onto Althius's ask block.
 */
export interface UiAskCardProps {
  block: AskBlock;
  canAnswer: boolean;
  onAnswer: (text: string) => Promise<void>;
}

function useAnswer(block: AskBlock, onAnswer: (text: string) => Promise<void>) {
  const { t } = useLingui();
  const [sent, setSent] = useState<string>();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = block.status === "answered" ? block.answer : sent;
  async function send(value: string) {
    if (pending !== null) return;
    setPending(value);
    setError(null);
    try {
      await onAnswer(value);
      setSent(value);
    } catch (err) {
      setError(errorText(err, t`Could not submit this answer`));
    } finally {
      setPending(null);
    }
  }
  return { answer, answered: answer !== undefined, pending, error, send };
}

function Outcome({ positive, children }: { positive: boolean; children: ReactNode }) {
  return (
    <div
      data-testid="ui-ask-outcome"
      className="mt-3.5 flex items-center gap-1.5 text-[13.5px] font-medium text-muted-foreground"
    >
      {positive ? <Check aria-hidden className="size-4" /> : <X aria-hidden className="size-4" />}
      {children}
    </div>
  );
}

function CardError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="mt-2 text-[13.5px] text-destructive">
      {error}
    </p>
  ) : null;
}

export function PlanApprovalCard({ block, canAnswer, onAnswer }: UiAskCardProps) {
  const { answer, answered, pending, error, send } = useAnswer(block, onAnswer);
  const items = block.plan?.items ?? [];
  return (
    <BuiCard data-testid="plan-approval-card" className="w-full min-w-0 max-w-xl px-5 py-4">
      <div className="text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
        <Trans>Plan</Trans>
      </div>
      <div className="mt-1 text-[15.5px] font-medium leading-[1.5] text-foreground">
        <ChatMarkdown>{block.text}</ChatMarkdown>
      </div>
      <ol className="mt-3 space-y-1.5">
        {items.map((item, index) => (
          <li key={`${index}:${item}`} className="flex gap-3 text-[15px] leading-[1.5]">
            <span
              aria-hidden
              className="label-brand grid size-6 shrink-0 place-items-center rounded-md border border-border/60 bg-muted text-[12px]"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 break-words">{item}</span>
          </li>
        ))}
      </ol>
      {answered ? (
        answer === PLAN_STOP_ACTION_ID ? (
          <Outcome positive={false}>
            <Trans>Stopped</Trans>
          </Outcome>
        ) : (
          <Outcome positive>
            <Trans>Plan approved</Trans>
          </Outcome>
        )
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            disabled={!canAnswer || pending !== null}
            onClick={() => void send(PLAN_APPROVE_ACTION_ID)}
          >
            {pending === PLAN_APPROVE_ACTION_ID ? (
              <Trans>Sending…</Trans>
            ) : (
              <Trans>Approve plan</Trans>
            )}
          </Button>
          <Button
            variant="outline"
            disabled={!canAnswer || pending !== null}
            onClick={() => void send(PLAN_STOP_ACTION_ID)}
          >
            <Trans>Stop</Trans>
          </Button>
        </div>
      )}
      <CardError error={error} />
    </BuiCard>
  );
}

export function ConfirmAskCard({ block, canAnswer, onAnswer }: UiAskCardProps) {
  const { t } = useLingui();
  const { answer, answered, pending, error, send } = useAnswer(block, onAnswer);
  const confirm = block.confirm ?? {};
  return (
    <BuiCard data-testid="confirm-ask-card" className="w-full min-w-0 max-w-xl px-5 py-4">
      <div className="text-[15.5px] font-medium leading-[1.5] text-foreground">
        <ChatMarkdown>{block.text}</ChatMarkdown>
      </div>
      {confirm.fields?.length ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14.5px] leading-[1.5]">
          {confirm.fields.map((field, index) => (
            <div key={`${index}:${field.label}`} className="contents">
              <dt className="text-muted-foreground">{field.label}</dt>
              <dd className="min-w-0 break-words text-foreground">{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {confirm.preview ? (
        <section
          aria-label={t`Preview`}
          className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-background px-3 py-2 text-[14.5px] leading-[1.55] text-foreground"
        >
          {confirm.preview}
        </section>
      ) : null}
      {answered ? (
        answer === CANCEL_ACTION_ID ? (
          <Outcome positive={false}>
            <Trans>Cancelled</Trans>
          </Outcome>
        ) : (
          <Outcome positive>
            <Trans>Confirmed</Trans>
          </Outcome>
        )
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant={confirm.danger ? "destructive" : "default"}
            disabled={!canAnswer || pending !== null}
            onClick={() => void send(CONFIRM_ACTION_ID)}
          >
            {pending === CONFIRM_ACTION_ID ? <Trans>Sending…</Trans> : <Trans>Confirm</Trans>}
          </Button>
          <Button
            variant="outline"
            disabled={!canAnswer || pending !== null}
            onClick={() => void send(CANCEL_ACTION_ID)}
          >
            <Trans>Cancel</Trans>
          </Button>
        </div>
      )}
      <CardError error={error} />
    </BuiCard>
  );
}

function FormFieldInput({
  field,
  value,
  invalid,
  disabled,
  onChange,
}: {
  field: AskFormField;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const label = (
    <Label htmlFor={id} className="text-[14px]">
      {field.label}
      {field.required ? (
        <span aria-hidden className="text-destructive">
          *
        </span>
      ) : null}
    </Label>
  );
  let control: ReactNode;
  if (field.kind === "segmented") {
    control = (
      <SegmentedControl
        label={field.label}
        value={value}
        onValueChange={onChange}
        options={(field.options ?? []).map((option) => ({ value: option, label: option }))}
      />
    );
  } else if (field.kind === "select") {
    control = (
      <NativeSelect
        id={id}
        className="w-full"
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">{t`Choose…`}</NativeSelectOption>
        {(field.options ?? []).map((option) => (
          <NativeSelectOption key={option} value={option}>
            {option}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    );
  } else if (field.kind === "textarea") {
    control = (
      <Textarea
        id={id}
        value={value}
        placeholder={field.placeholder}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        maxLength={2000}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else {
    control = (
      <Input
        id={id}
        type={field.kind === "date" ? "date" : "text"}
        value={value}
        placeholder={field.placeholder}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        maxLength={2000}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      {label}
      {control}
      {invalid ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Fill in this field</Trans>
        </p>
      ) : null}
    </div>
  );
}

function AnswerRows({ text }: { text: string }) {
  return (
    <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14.5px] leading-[1.5]">
      {text.split("\n").map((line, index) => {
        const split = line.indexOf(": ");
        return (
          <div key={`${index}:${line}`} className="contents">
            <dt className="text-muted-foreground">{split > 0 ? line.slice(0, split) : ""}</dt>
            <dd className="min-w-0 break-words">{split > 0 ? line.slice(split + 2) : line}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export function FormAskCard({ block, canAnswer, onAnswer }: UiAskCardProps) {
  const form = block.form as AskForm;
  const { answer, answered, pending, error, send } = useAnswer(block, onAnswer);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(form.fields.map((field) => [field.id, field.value ?? ""])),
  );
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const locked = !canAnswer || pending !== null;
  function submit() {
    const missing = missingFormFields(form, values);
    setFailed(new Set(missing));
    if (missing.length > 0) return;
    void send(formAnswerText(form, values));
  }
  return (
    <BuiCard data-testid="form-ask-card" className="w-full min-w-0 max-w-xl px-5 py-4">
      <div className="text-[15.5px] font-medium leading-[1.5] text-foreground">
        <ChatMarkdown>{block.text}</ChatMarkdown>
      </div>
      {answered ? (
        <>
          {answer ? <AnswerRows text={answer} /> : null}
          <Outcome positive>
            <Trans>Sent</Trans>
          </Outcome>
        </>
      ) : (
        <form
          noValidate
          className="mt-3 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {form.fields.map((field) => (
            <FormFieldInput
              key={field.id}
              field={field}
              value={values[field.id] ?? ""}
              invalid={failed.has(field.id)}
              disabled={locked}
              onChange={(value) => {
                setValues((current) => ({ ...current, [field.id]: value }));
                if (value.trim() && failed.has(field.id))
                  setFailed((current) => new Set([...current].filter((id) => id !== field.id)));
              }}
            />
          ))}
          <div className="flex pt-1">
            <Button type="submit" disabled={locked}>
              {pending !== null ? <Trans>Sending…</Trans> : (form.submit ?? <Trans>Send</Trans>)}
            </Button>
          </div>
        </form>
      )}
      <CardError error={error} />
    </BuiCard>
  );
}
