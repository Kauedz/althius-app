import type { Sequence } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import type { SequenceAction } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { SequenceActions } from "./sequence-actions";
import { useChannelLabels, useSequenceNote, useStatusLabels } from "./sequence-labels";

/** One sequence with its steps, and the decisions its status allows. Its name opens the page where it is edited. */
export function SequenceCard({
  sequence,
  onAction,
  showAccount = false,
}: {
  sequence: Sequence;
  onAction: (action: SequenceAction, id: string) => Promise<void>;
  showAccount?: boolean;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const statuses = useStatusLabels();
  const note = useSequenceNote(sequence);
  const wait = (days: number) => t`D+${days}`;
  const next = sequence.steps.find((step) => step.order === sequence.nextStep?.order);

  return (
    <article
      aria-label={sequence.name}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-base font-medium">
          <Link to={`/app/sequencias/${sequence.id}`} className="hover:underline">
            {sequence.name}
          </Link>
        </h3>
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
        {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
      </header>
      {next ? (
        <p className="text-sm text-muted-foreground">
          {t`Next: ${next.title} · ${new Date(sequence.nextStep?.dueAt ?? "").toLocaleDateString()}`}
        </p>
      ) : null}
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
      <SequenceActions sequence={sequence} onAction={onAction} />
    </article>
  );
}
