import type { VariableData } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Clock, Pause } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { authClient } from "../../lib/auth";
import { useRegisterCopilotContext } from "../../lib/copilot-context";
import { rpc } from "../../lib/rpc";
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
import { useWaitReason, useWhen } from "./sequence-times";
import { StepEditor } from "./step-editor";
import { StepList } from "./step-list";
import { StepManualSend } from "./step-manual-send";

function BackLink() {
  return (
    <Link
      to="/app/sequencias"
      className="inline-flex items-center gap-1.5 self-start text-label text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" />
      <Trans>Sequences</Trans>
    </Link>
  );
}

/**
 * One sequence: who it is for, its steps in order and each step's text with a live preview of how it arrives.
 * Proposed sequences are editable; active sequences can unlock step editing; once ended, it is read-only.
 */
export function SequencePage({ sequenceId }: { sequenceId: string }) {
  const { t } = useLingui();
  const { sequences, loading, act, edit, markSent, retryStep, answer } = useSequences();
  const navigate = useNavigate();
  const sequence = sequences.find((item) => item.id === sequenceId);
  const { account, contacts } = useSequenceContext(sequence?.accountId);
  const sessionUser = authClient.useSession().data?.user as
    | { name?: string; email?: string }
    | undefined;
  const senderName = sessionUser?.name;
  const senderEmail = sessionUser?.email;
  const statuses = useStatusLabels();
  const note = useSequenceNote(
    sequence ?? { status: "proposed", pauseReason: null, endedBy: null },
  );
  const when = useWhen(sequence?.schedule.timezone ?? "America/Sao_Paulo");
  const waitText = useWaitReason();
  // Null while the person has not touched anything: the page then follows the server.
  const [drafts, setDrafts] = useState<StepDraft[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeEditing, setActiveEditing] = useState(false);

  useRegisterCopilotContext(
    sequence
      ? {
          entityId: sequence.id,
          entityName: sequence.name,
          summary: `Open sequence: "${sequence.name}" (status: ${sequence.status}, ${sequence.steps.length} steps${account ? `, account: ${account.name}` : ""}).`,
        }
      : null,
  );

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

  const editable =
    sequence.status === "proposed" || (sequence.status === "active" && activeEditing);
  const server = draftsOf(sequence);
  const steps = editable ? (drafts ?? server) : server;
  const current = Math.min(selected, steps.length - 1);
  const step = steps[current];
  const ordered = [...sequence.steps].sort((a, b) => a.order - b.order);
  const currentStepRow = ordered[current];
  const isStepSent = currentStepRow?.status === "sent";
  const isStepSkipped = currentStepRow?.status === "skipped";
  const stepEditable = editable && !isStepSent && !isStepSkipped;
  const sentCount = sequence.steps.filter((s) => s.status === "sent").length;
  const shownName = editable ? (name ?? sequence.name) : sequence.name;
  const dirty =
    editable &&
    ((drafts !== null && !sameDrafts(drafts, server)) ||
      (name !== null && name.trim() !== sequence.name));
  const savable = dirty && shownName.trim() !== "" && steps.every(isComplete);

  // Only the next eligible step of a running sequence can be sent by hand, once saved and with any tree question answered.
  const nextPending = ordered.find(
    (item) =>
      item.status === "pending" &&
      (!item.condition || sequence.outcomes?.[item.condition] === (item.branch ?? "yes")),
  );
  const sendable =
    (sequence.status === "active" || sequence.status === "paused") &&
    !dirty &&
    currentStepRow !== undefined &&
    currentStepRow.id === nextPending?.id;

  const people = [
    ...new Set(steps.flatMap((item) => (item.contactId ? [item.contactId] : []))),
  ].flatMap((id) => contacts.find((contact) => contact.id === id)?.name ?? []);
  const contact = contacts.find((item) => item.id === step?.contactId);
  const data: VariableData = {
    account: account ?? { name: sequence.accountName, domain: sequence.accountDomain },
    contact: contact ?? undefined,
    sender: { name: senderName },
  };

  const nextPlanned = sequence.steps.find((item) => item.order === sequence.nextStep?.order);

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
      setActiveEditing(false);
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
        <span className="inline-flex h-[22px] items-center rounded-full border border-border/60 px-2 text-[12px] text-muted-foreground">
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
        >
          {sequence.status === "active" && !activeEditing ? (
            <Button variant="outline" size="sm" onClick={() => setActiveEditing(true)}>
              <Trans>Edit steps</Trans>
            </Button>
          ) : null}
        </SequenceActions>
      </header>

      {sequence.status === "active" && nextPending && nextPlanned ? (
        <div
          className={
            waitText(nextPlanned)
              ? "flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm"
              : "flex items-center gap-3 rounded-xl border border-border/60 bg-card px-4 py-3 text-sm"
          }
        >
          <span
            className={
              waitText(nextPlanned)
                ? "flex size-8 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning"
                : "flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
            }
          >
            <Clock className="size-4" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <span className="font-medium text-foreground">
              {nextPlanned.scheduledAt
                ? t`Next: step ${nextPending.order} ${when(nextPlanned.scheduledAt)}`
                : t`Next: step ${nextPending.order}`}
            </span>
            {waitText(nextPlanned) ? (
              <span className="text-xs text-warning">{waitText(nextPlanned)}</span>
            ) : null}
          </div>
        </div>
      ) : sequence.status === "proposed" ? (
        <p className="text-xs text-muted-foreground">
          <Trans>The time of each step is set when you approve.</Trans>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Pause aria-hidden="true" className="size-3.5 shrink-0" />
          {steps.some((item) => item.condition === "replied") ? (
            <Trans>
              A reply or any other interaction pauses it; continuing follows the Yes branch. With no
              interaction, it follows the No branch.
            </Trans>
          ) : (
            <Trans>Any reply from this account pauses the whole sequence for human review.</Trans>
          )}
        </span>
        {people.length > 0 ? (
          <ul className="flex flex-wrap items-center gap-1.5">
            {people.map((person) => (
              <li
                key={person}
                className="max-w-44 truncate rounded-full border border-border bg-card px-2.5 py-0.5 text-xs text-foreground"
                title={person}
              >
                {person}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <SequenceScheduleCard
        key={JSON.stringify(sequence.schedule)}
        schedule={sequence.schedule}
        editable={sequence.status !== "ended"}
        defaultOpen={false}
        onSave={(schedule) => edit(sequenceId, { schedule })}
      />
      {step ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(24rem,33rem)_minmax(0,1fr)]">
          <StepList
            steps={steps}
            sent={sequence.steps.map((item) => item.status === "sent")}
            selected={current}
            onSelect={setSelected}
            agenda={steps.length === sequence.steps.length ? sequence.steps : undefined}
            timezone={sequence.schedule.timezone}
            senderName={senderName}
            outcomes={sequence.outcomes}
            onAnswer={
              (sequence.status === "active" || sequence.status === "paused") && !dirty
                ? (condition, outcome) =>
                    void answer({ id: sequence.id, condition, outcome }).catch(() =>
                      setFailed(true),
                    )
                : undefined
            }
            onAdd={
              editable
                ? () => {
                    update([...steps, blankStep()]);
                    setSelected(steps.length);
                  }
                : undefined
            }
          />
          <div
            key={current}
            className="t-panel-reveal flex min-w-0 flex-col gap-4 lg:border-l lg:border-border/70 lg:pl-5"
          >
            {isStepSent ? (
              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <Trans>This step was already sent and is read-only.</Trans>
              </div>
            ) : isStepSkipped ? (
              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <Trans>Left out: the other answer was chosen</Trans>
              </div>
            ) : null}
            <StepEditor
              step={step}
              index={current}
              total={steps.length}
              hasInviteBefore={steps
                .slice(0, current)
                .some(
                  (s) =>
                    s.channel === "linkedin" &&
                    (s.linkedinKind === "connection" || s.linkedinKind === "connection_note"),
                )}
              senderEmail={senderEmail}
              selectedContactPhone={contact?.phone}
              waitReasonText={
                currentStepRow && currentStepRow.status === "pending"
                  ? waitText(currentStepRow)
                  : null
              }
              onValidateWhatsapp={
                rpc.senderAccounts?.validateWhatsapp
                  ? (phone) => rpc.senderAccounts.validateWhatsapp({ phone })
                  : undefined
              }
              onRetry={
                currentStepRow &&
                sequence.status === "active" &&
                (currentStepRow.waitReason === "send_failed" ||
                  currentStepRow.waitReason === "unreachable" ||
                  currentStepRow.waitReason === "no_account")
                  ? () => retryStep(sequenceId, currentStepRow.id)
                  : undefined
              }
              editable={stepEditable}
              contacts={contacts.map(({ id, name: contactName }) => ({ id, name: contactName }))}
              data={data}
              onChange={(patch) =>
                update(steps.map((item, at) => (at === current ? { ...item, ...patch } : item)))
              }
              onMove={(by) => {
                if (current < sentCount || current + by < sentCount) return;
                update(moveStep(steps, current, by));
                setSelected(current + by);
              }}
              onDelete={() => {
                if (current < sentCount) return;
                update(removeStep(steps, current));
                setSelected(Math.max(sentCount, current - 1));
              }}
            />
            {editable ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {dirty ? (
                    <Button
                      variant="outline"
                      disabled={saving}
                      className="rounded-full"
                      onClick={() => {
                        setDrafts(null);
                        setName(null);
                        setFailed(false);
                        setActiveEditing(false);
                      }}
                    >
                      <Trans>Discard</Trans>
                    </Button>
                  ) : null}
                  <Button
                    disabled={!savable || saving}
                    className="rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:bg-muted disabled:text-muted-foreground"
                    onClick={() => void save()}
                  >
                    <Trans>Save</Trans>
                  </Button>
                </div>
              </div>
            ) : null}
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
      {/* Outside the editable part: a save that fails may be because someone decided first, and the page is then read-only. */}
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
    </div>
  );
}
