import { Trans, useLingui } from "@lingui/react/macro";
import type { Sequence, SequenceStatus, UpdateSequenceInput } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { SequenceAction } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { SequenceEditor } from "./sequence-editor";
import { useChannelLabels } from "./sequence-labels";

function useLabels() {
  const { t } = useLingui();
  const statuses: Record<SequenceStatus, string> = {
    proposed: t`Proposed`,
    active: t`Active`,
    paused: t`Paused`,
    ended: t`Ended`,
  };
  return { statuses, wait: (days: number) => t`D+${days}` };
}

/** What a person can do with a sequence in each status; a bot can only propose. */
const ACTIONS: Record<SequenceStatus, SequenceAction[]> = {
  proposed: ["approve", "reject"],
  active: ["pause", "end"],
  paused: ["resume", "end"],
  ended: [],
};

/** One sequence with its steps, and the decisions its status allows. */
export function SequenceCard({
  sequence,
  onAction,
  onEdit,
  showAccount = false,
}: {
  sequence: Sequence;
  onAction: (action: SequenceAction, id: string) => Promise<void>;
  /** Offered only on a proposed sequence. */
  onEdit?: (id: string, input: Omit<UpdateSequenceInput, "id">) => Promise<void>;
  showAccount?: boolean;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const { statuses, wait } = useLabels();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const labels: Record<SequenceAction, string> = {
    approve: t`Approve`,
    reject: t`Reject`,
    pause: t`Pause`,
    resume: t`Resume`,
    end: t`End`,
  };
  const archived = sequence.pauseReason === "account_archived";
  const next = sequence.steps.find((step) => step.order === sequence.nextStep?.order);
  const why =
    sequence.status === "paused" && archived
      ? t`The account is archived`
      : sequence.status === "paused" && sequence.pauseReason === "replied"
        ? t`The contact replied`
        : sequence.status === "paused" && sequence.pauseReason === "sender_lost"
          ? t`The sender account needs attention`
          : sequence.status === "ended" && sequence.endedBy === "rejected"
            ? t`Rejected`
            : sequence.status === "ended" && sequence.endedBy === "meeting"
              ? t`Meeting booked`
              : null;

  async function run(action: SequenceAction) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAction(action, sequence.id);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      aria-label={sequence.name}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-base font-medium">{sequence.name}</h3>
        <span className="rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
          {statuses[sequence.status]}
        </span>
        {showAccount ? (
          <span className="flex items-center gap-2">
            <CompanyMark
              name={sequence.accountName}
              domain={sequence.accountDomain}
              className="size-5 text-[10px]"
            />
            <Link
              to={`/app/contas/${sequence.accountId}`}
              className="text-sm text-muted-foreground underline underline-offset-3 hover:text-foreground"
            >
              {sequence.accountName}
            </Link>
          </span>
        ) : null}
        {why ? <span className="text-xs text-muted-foreground">{why}</span> : null}
      </header>
      {next ? (
        <p className="text-sm text-muted-foreground">
          {t`Next: ${next.title} · ${new Date(sequence.nextStep?.dueAt ?? "").toLocaleDateString()}`}
        </p>
      ) : null}
      {editing && onEdit ? (
        <SequenceEditor
          sequence={sequence}
          onSave={async (input) => {
            await onEdit(sequence.id, input);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <ol className="flex flex-col gap-2">
            {sequence.steps.map((step) => (
              <li key={step.id} className="flex flex-col gap-0.5 text-sm">
                <p>
                  <span className="text-muted-foreground">
                    {step.order}. {channels[step.channel]}
                    {step.delayDays > 0 ? ` · ${wait(step.delayDays)}` : ""}
                    {" · "}
                  </span>
                  {step.title}
                </p>
                <details className="text-muted-foreground">
                  <summary className="cursor-pointer truncate text-xs">
                    {step.subject ?? step.body}
                  </summary>
                  <p className="mt-1 whitespace-pre-wrap">{step.body}</p>
                </details>
              </li>
            ))}
          </ol>
          {ACTIONS[sequence.status].length > 0 || (onEdit && sequence.status === "proposed") ? (
            <div className="flex flex-wrap items-center gap-2">
              {ACTIONS[sequence.status].map((action, index) => (
                <Button
                  key={action}
                  size="sm"
                  variant={index === 0 ? "default" : "outline"}
                  disabled={busy || (action === "resume" && archived)}
                  onClick={() => void run(action)}
                >
                  {labels[action]}
                </Button>
              ))}
              {onEdit && sequence.status === "proposed" ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(true)}>
                  <Trans>Edit</Trans>
                </Button>
              ) : null}
              {failed ? (
                <p role="alert" className="text-[13px] text-destructive">
                  <Trans>Couldn't do it. Try again.</Trans>
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}
