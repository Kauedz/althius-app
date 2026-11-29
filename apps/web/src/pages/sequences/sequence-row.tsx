import type { Sequence } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import type { SequenceAction } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { SequenceActions } from "./sequence-actions";
import { useSequenceNote, useStatusLabels } from "./sequence-labels";

/**
 * A sequence in the list: the company, its name, how many steps and which goes next. The name is the link and
 * stretches over the row, so a click anywhere opens the sequence; the decisions sit above it.
 */
export function SequenceRow({
  sequence,
  onAction,
}: {
  sequence: Sequence;
  onAction: (action: SequenceAction, id: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const statuses = useStatusLabels();
  const note = useSequenceNote(sequence);
  const steps = sequence.steps.length;
  const next = sequence.steps.find((step) => step.order === sequence.nextStep?.order);
  return (
    <article
      aria-label={sequence.name}
      className="relative flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring"
    >
      <CompanyMark
        name={sequence.accountName}
        domain={sequence.accountDomain}
        className="size-9 text-sm"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="truncate text-base font-medium">
          <Link
            to={`/app/sequencias/${sequence.id}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {sequence.name}
          </Link>
        </h2>
        <p className="truncate text-sm text-muted-foreground">
          {sequence.accountName}
          {" · "}
          {steps === 1 ? t`${steps} step` : t`${steps} steps`}
          {next
            ? ` · ${t`Next: ${next.title} · ${new Date(sequence.nextStep?.dueAt ?? "").toLocaleDateString()}`}`
            : ""}
        </p>
      </div>
      <span className="rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
        {statuses[sequence.status]}
      </span>
      {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
      <div className="relative z-10">
        <SequenceActions sequence={sequence} onAction={onAction} />
      </div>
    </article>
  );
}
