import type { VariableData } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Pause } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { authClient } from "../../lib/auth";
import { useSequenceContext, useSequences } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { SequenceActions } from "./sequence-actions";
import type { StepDraft } from "./sequence-draft";
import {
  blankStep,
  draftsOf,
  isComplete,
  moveStep,
  removeStep,
  sameDrafts,
  toStepInputs,
} from "./sequence-draft";
import { useSequenceNote, useStatusLabels } from "./sequence-labels";
import { SequenceScheduleCard } from "./sequence-schedule-card";
import { StepEditor } from "./step-editor";
import { StepList } from "./step-list";
import { StepManualSend } from "./step-manual-send";

function BackLink() {
  return (
    <Link
      to="/app/sequencias"
      className="inline-flex items-center gap-1.5 self-start text-label tracking-wide text-muted-foreground uppercase hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" />
      <Trans>Sequences</Trans>
    </Link>
  );
}

/**
 * One sequence: who it is for, its steps in order and each step's text with a live preview of how it arrives. A
 * proposal can be rewritten here, and the changes are saved together; once decided, it is read-only.
 */
export function SequencePage({ sequenceId }: { sequenceId: string }) {
  const { t } = useLingui();
  const { sequences, loading, act, edit, markSent } = useSequences();
  const navigate = useNavigate();
  const sequence = sequences.find((item) => item.id === sequenceId);
  const { account, contacts } = useSequenceContext(sequence?.accountId);
  const senderName = authClient.useSession().data?.user.name;
  const statuses = useStatusLabels();
  const note = useSequenceNote(
    sequence ?? { status: "proposed", pauseReason: null, endedBy: null },
  );
  // Null while the person has not touched anything: the page then follows the server.
  const [drafts, setDrafts] = useState<StepDraft[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!sequence) {
    return loading ? null : (
      <div className="flex flex-col gap-3 px-6 pb-6">
        <BackLink />
        <p className="text-sm text-muted-foreground">
          <Trans>Sequence not found</Trans>
        </p>
      </div>
    );
  }

  const editable = sequence.status === "proposed";
  const server = draftsOf(sequence);
  const steps = editable ? (drafts ?? server) : server;
  const current = Math.min(selected, steps.length - 1);
  const step = steps[current];
  const shownName = editable ? (name ?? sequence.name) : sequence.name;
  const dirty =
    editable &&
    ((drafts !== null && !sameDrafts(drafts, server)) ||
      (name !== null && name.trim() !== sequence.name));
  const savable = dirty && shownName.trim() !== "" && steps.every(isComplete);

  // Only the next step of a running sequence can be sent by hand, and only once it has been saved as it is.
  const ordered = [...sequence.steps].sort((a, b) => a.order - b.order);
  const nextPending = ordered.find((item) => item.status === "pending");
  const sendable =
    (sequence.status === "active" || sequence.status === "paused") &&
    ordered[current] !== undefined &&
    ordered[current]?.id === nextPending?.id;

  const people = [
    ...new Set(steps.flatMap((item) => (item.contactId ? [item.contactId] : []))),
  ].flatMap((id) => contacts.find((contact) => contact.id === id)?.name ?? []);
  const contact = contacts.find((item) => item.id === step?.contactId);
  const data: VariableData = {
    account: account ?? { name: sequence.accountName, domain: sequence.accountDomain },
    contact: contact ?? undefined,
    sender: { name: senderName },
  };

  const update = (next: StepDraft[]) => {
    setDrafts(next);
    setFailed(false);
  };

  async function save() {
    if (saving || !savable) return;
    setSaving(true);
    setFailed(false);
    try {
      await edit(sequenceId, { name: shownName.trim(), steps: toStepInputs(steps) });
      setDrafts(null);
      setName(null);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pb-6">
      <BackLink />
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CompanyMark
          name={sequence.accountName}
          domain={sequence.accountDomain}
          className="size-12 text-base"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-heading2">
            {editable ? (
              <Input
                aria-label={t`Name`}
                value={shownName}
                onChange={(event) => {
                  setName(event.target.value);
                  setFailed(false);
                }}
                className="text-heading2 font-light"
              />
            ) : (
              sequence.name
            )}
          </h2>
          <p className="text-sm text-muted-foreground">
            {people.length === 1 ? t`${people.length} contact` : t`${people.length} contacts`}
            {" · "}
            {steps.length === 1 ? t`${steps.length} step` : t`${steps.length} steps`}
            {" · "}
            <Link
              to={`/app/contas/${sequence.accountId}`}
              className="underline underline-offset-3 hover:text-foreground"
            >
              {sequence.accountName}
            </Link>
          </p>
        </div>
        <span className="rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
          {statuses[sequence.status]}
        </span>
        {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
        <SequenceActions
          sequence={sequence}
          onAction={async (action, id) => {
            await act(action, id);
            if (action === "delete") navigate("/app/sequencias");
          }}
          disabled={dirty}
        />
      </header>
      <p className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
        <Pause aria-hidden="true" className="size-4 shrink-0" />
        <Trans>Any reply from this account pauses the whole sequence for human review.</Trans>
      </p>
      {people.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {people.map((person) => (
            <li key={person} className="rounded-full border border-border px-2.5 py-0.5 text-sm">
              {person}
            </li>
          ))}
        </ul>
      ) : null}
      <SequenceScheduleCard
        key={JSON.stringify(sequence.schedule)}
        schedule={sequence.schedule}
        editable={sequence.status !== "ended"}
        onSave={(schedule) => edit(sequenceId, { schedule })}
      />
      {step ? (
        <div className="grid gap-4 rounded-xl border border-border bg-card p-4 md:grid-cols-[18rem_minmax(0,1fr)]">
          <StepList
            steps={steps}
            sent={sequence.steps.map((item) => item.status === "sent")}
            selected={current}
            onSelect={setSelected}
            onAdd={
              editable
                ? () => {
                    update([...steps, blankStep()]);
                    setSelected(steps.length);
                  }
                : undefined
            }
          />
          <div className="flex min-w-0 flex-col gap-4">
            <StepEditor
              step={step}
              index={current}
              total={steps.length}
              editable={editable}
              contacts={contacts.map(({ id, name: contactName }) => ({ id, name: contactName }))}
              data={data}
              onChange={(patch) =>
                update(steps.map((item, at) => (at === current ? { ...item, ...patch } : item)))
              }
              onMove={(by) => {
                update(moveStep(steps, current, by));
                setSelected(current + by);
              }}
              onDelete={() => {
                update(removeStep(steps, current));
                setSelected(Math.max(0, current - 1));
              }}
            />
            {sendable && step ? (
              <StepManualSend
                step={step}
                contact={contact}
                data={data}
                onSent={() => markSent(sequenceId, ordered[current]?.id ?? "")}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!savable || saving} onClick={() => void save()}>
            <Trans>Save</Trans>
          </Button>
          {dirty ? (
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => {
                setDrafts(null);
                setName(null);
                setFailed(false);
              }}
            >
              <Trans>Discard</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}
      {/* Outside the editable part: a save that fails may be because someone decided first, and the page is then read-only. */}
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
    </div>
  );
}
