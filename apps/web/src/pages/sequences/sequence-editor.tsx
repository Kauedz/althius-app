import { Trans, useLingui } from "@lingui/react/macro";
import type { Sequence, SequenceChannel, UpdateSequenceInput } from "@rakazo/contracts";
import { Button, Input, Textarea } from "@rakazo/ui-web";
import { useState } from "react";
import { useChannelLabels } from "./sequence-labels";

interface DraftStep {
  channel: SequenceChannel;
  contactId: string | null;
  delayDays: number;
  title: string;
  subject: string;
  body: string;
}

const draftOf = (sequence: Sequence): DraftStep[] =>
  sequence.steps.map((step) => ({
    channel: step.channel,
    contactId: step.contactId,
    delayDays: step.delayDays,
    title: step.title,
    subject: step.subject ?? "",
    body: step.body,
  }));

/** Edits the name and the steps of a proposed sequence; saving replaces all the steps at once. */
export function SequenceEditor({
  sequence,
  onSave,
  onCancel,
}: {
  sequence: Sequence;
  onSave: (input: Omit<UpdateSequenceInput, "id">) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const [name, setName] = useState(sequence.name);
  const [steps, setSteps] = useState(() => draftOf(sequence));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const change = (index: number, patch: Partial<DraftStep>) =>
    setSteps((current) => current.map((step, at) => (at === index ? { ...step, ...patch } : step)));

  async function save() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({
        name,
        steps: steps.map((step) => ({
          channel: step.channel,
          title: step.title,
          ...(step.channel === "email" && step.subject ? { subject: step.subject } : {}),
          body: step.body,
          delayDays: step.delayDays,
          ...(step.contactId ? { contactId: step.contactId } : {}),
        })),
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Input aria-label={t`Name`} value={name} onChange={(event) => setName(event.target.value)} />
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => (
          // The list only shrinks, and a step has no id of its own until saved, so its place is its key.
          <li key={index} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">
                {index + 1}. {channels[step.channel]}
              </span>
              <Input
                aria-label={t`Title`}
                value={step.title}
                onChange={(event) => change(index, { title: event.target.value })}
                className="min-w-40 flex-1"
              />
              {index > 0 ? (
                <Input
                  aria-label={t`Business days`}
                  type="number"
                  min={0}
                  max={60}
                  value={step.delayDays}
                  onChange={(event) =>
                    change(index, { delayDays: Math.max(0, Number(event.target.value) || 0) })
                  }
                  className="w-20"
                />
              ) : null}
            </div>
            {step.channel === "email" ? (
              <Input
                aria-label={t`Subject`}
                value={step.subject}
                onChange={(event) => change(index, { subject: event.target.value })}
              />
            ) : null}
            <Textarea
              aria-label={t`Message`}
              value={step.body}
              onChange={(event) => change(index, { body: event.target.value })}
            />
            <div>
              <Button
                variant="ghost"
                size="sm"
                disabled={steps.length === 1}
                onClick={() => setSteps((current) => current.filter((_, at) => at !== index))}
              >
                <Trans>Remove step</Trans>
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          <Trans>Save</Trans>
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do it. Try again.</Trans>
          </p>
        ) : null}
      </div>
    </div>
  );
}
