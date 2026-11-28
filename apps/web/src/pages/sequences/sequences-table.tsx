import type { Sequence, SequenceChannel, SequenceStep } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { GitBranch, SearchX } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { ColumnFilterHeader } from "../../components/ColumnFilterHeader";
import { EmptyState } from "../../components/list-toolbar";
import type { ColumnFilters, ColumnValues } from "../../lib/column-filters";
import { distinctValues } from "../../lib/column-filters";
import type { SequenceAction } from "../../lib/sequences/use-sequences";
import { CompanyMark } from "../accounts/account-parts";
import { FIRST_CELL, FIRST_HEAD, HEAD } from "../accounts/table-style";
import { ChannelMark } from "./channel-mark";
import { SequenceActions } from "./sequence-actions";
import { useChannelLabels, useSequenceNote, useStatusLabels } from "./sequence-labels";
import { useWaitReason, useWhen } from "./sequence-times";

export type SequenceColumn = "company" | "owner" | "channel" | "status";

const STICKY_ACTIONS_HEAD = cn(HEAD, "right-0 z-3 bg-background text-right");
const STICKY_ACTIONS_CELL = cn(FIRST_CELL, "left-auto right-0 text-right");

/** Values exposed for each filterable column in the sequences table. */
export function useSequenceColumns(): Record<SequenceColumn, ColumnValues<Sequence>> {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const statuses = useStatusLabels();
  return {
    company: (seq) => seq.accountName,
    owner: (seq) => seq.ownerName?.trim() || seq.createdByName?.trim() || t`Unassigned`,
    channel: (seq) => [...new Set(seq.steps.map((s) => channels[s.channel as SequenceChannel]))],
    status: (seq) => statuses[seq.status],
  };
}

function nextPendingStepOf(sequence: Sequence): SequenceStep | undefined {
  const ordered = [...sequence.steps].sort((a, b) => a.order - b.order);
  return (
    ordered.find((step) => step.order === sequence.nextStep?.order) ??
    ordered.find(
      (step) =>
        step.status === "pending" &&
        (!step.condition || sequence.outcomes?.[step.condition] === (step.branch ?? "yes")),
    ) ??
    ordered.find((step) => step.status === "pending")
  );
}

function NextStepCell({ sequence }: { sequence: Sequence }) {
  const when = useWhen(sequence.schedule.timezone);
  const waitText = useWaitReason();
  if (sequence.status !== "active") {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const next = nextPendingStepOf(sequence);
  if (!next) return <span className="text-xs text-muted-foreground">—</span>;
  const reason = waitText(next);
  const scheduled = next.scheduledAt
    ? when(next.scheduledAt)
    : sequence.nextStep?.dueAt && !reason
      ? when(sequence.nextStep.dueAt)
      : null;

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate text-xs text-foreground">
        {next.title}
        {scheduled ? (
          <span className="font-normal text-muted-foreground"> · {scheduled}</span>
        ) : null}
      </span>
      {reason ? <span className="truncate text-[11px] text-warning">{reason}</span> : null}
    </div>
  );
}

function StatusCell({ sequence }: { sequence: Sequence }) {
  const statuses = useStatusLabels();
  const note = useSequenceNote(sequence);
  const badgeTone =
    sequence.status === "active"
      ? "border-success/30 bg-success/12 text-success"
      : sequence.status === "paused"
        ? "border-warning/30 bg-warning/12 text-warning"
        : sequence.status === "proposed"
          ? "border-border/60 bg-muted/50 text-foreground"
          : "border-border/60 bg-transparent text-muted-foreground";
  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5">
      <span
        className={cn(
          "inline-flex h-[22px] items-center rounded-full border px-2 text-[12px] font-normal",
          badgeTone,
        )}
      >
        {statuses[sequence.status]}
      </span>
      {note ? <span className="truncate text-[11px] text-muted-foreground">{note}</span> : null}
    </div>
  );
}

/** Sequences table matching the workspace Accounts table aesthetic, with sticky company and action columns. */
export function SequencesTable({
  sequences,
  onAction,
  filters,
  onResetFilters,
}: {
  sequences: Sequence[];
  onAction: (action: SequenceAction, id: string) => Promise<void>;
  filters?: {
    all: readonly Sequence[];
    ticked: ColumnFilters;
    onChange: (column: SequenceColumn, ticked: Set<string> | null) => void;
  };
  onResetFilters?: () => void;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const columns = useSequenceColumns();
  const channels = useChannelLabels();

  const title = (column: SequenceColumn, label: string) =>
    filters ? (
      <ColumnFilterHeader
        label={label}
        values={distinctValues(filters.all, columns[column])}
        ticked={filters.ticked[column]}
        onChange={(ticked) => filters.onChange(column, ticked)}
      />
    ) : (
      label
    );

  return (
    <Table className="w-full table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className={cn(FIRST_HEAD, "w-[18%] min-w-[10rem]")}>
            {title("company", t`Company`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[17%] min-w-[9.5rem]")}>
            <Trans>Sequence</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[13%] min-w-[7.5rem]")}>
            {title("owner", t`Owner`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[9%] min-w-[5.5rem]")}>
            {title("channel", t`Channels`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[7%] min-w-[4.25rem]")}>
            <Trans>Steps</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[18%] min-w-[10rem]")}>
            <Trans>Next step</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[11%] min-w-[6.5rem]")}>
            {title("status", t`Status`)}
          </TableHead>
          <TableHead className={cn(STICKY_ACTIONS_HEAD, "w-[14rem] min-w-[14rem]")}>
            <span className="sr-only">
              <Trans>Actions</Trans>
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sequences.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={8} className="p-0">
              <EmptyState
                className="py-10"
                icon={<SearchX aria-hidden="true" />}
                title={<Trans>No sequences match this filter</Trans>}
                action={
                  onResetFilters ? (
                    <Button size="sm" variant="outline" onClick={onResetFilters}>
                      <Trans>Clear filters</Trans>
                    </Button>
                  ) : undefined
                }
              />
            </TableCell>
          </TableRow>
        ) : (
          sequences.map((sequence) => {
            const sentCount = sequence.steps.filter((step) => step.status === "sent").length;
            const totalCount = sequence.steps.length;
            const distinctChannels = [...new Set(sequence.steps.map((step) => step.channel))];
            const hasBranches = sequence.steps.some((step) => Boolean(step.condition));
            const owner = sequence.ownerName?.trim() || sequence.createdByName?.trim() || null;
            const createdBy = sequence.createdByName?.trim() || null;
            return (
              <TableRow
                key={sequence.id}
                className="group/row h-12 cursor-pointer hover:bg-foreground/[0.03]"
                onClick={(event) => {
                  const target = event.target as HTMLElement | null;
                  if (target?.closest("button, input, a, [role='menuitem']")) return;
                  navigate(`/app/sequencias/${sequence.id}`);
                }}
              >
                <TableCell className={FIRST_CELL}>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <CompanyMark
                      name={sequence.accountName}
                      domain={sequence.accountDomain}
                      className="size-6 shrink-0 text-[11px]"
                    />
                    <Link
                      to={`/app/sequencias/${sequence.id}`}
                      className="truncate font-medium text-foreground hover:underline focus-visible:outline-none"
                    >
                      {sequence.accountName}
                    </Link>
                  </span>
                </TableCell>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Link
                      to={`/app/sequencias/${sequence.id}`}
                      className="truncate text-sm text-foreground hover:underline focus-visible:outline-none"
                    >
                      {sequence.name}
                    </Link>
                    {hasBranches ? (
                      <GitBranch
                        aria-label={t`Conditional branches`}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-xs text-foreground">
                      {owner ?? t`Unassigned`}
                    </span>
                    {createdBy && owner && createdBy !== owner ? (
                      <span className="truncate text-[11px] text-muted-foreground">
                        {t`Created by ${createdBy}`}
                      </span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1.5">
                    {distinctChannels.length > 0 ? (
                      distinctChannels.map((channel) => (
                        <span
                          key={channel}
                          title={channels[channel]}
                          className="inline-flex size-6 items-center justify-center"
                        >
                          <ChannelMark channel={channel} size={16} />
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <span
                      aria-hidden="true"
                      className="h-1 w-12 overflow-hidden rounded-full bg-muted"
                    >
                      <span
                        className="block h-full rounded-full bg-foreground/60"
                        style={{ width: `${totalCount ? (sentCount / totalCount) * 100 : 0}%` }}
                      />
                    </span>
                    {sentCount}/{totalCount}
                  </span>
                </TableCell>
                <TableCell>
                  <NextStepCell sequence={sequence} />
                </TableCell>
                <TableCell>
                  <StatusCell sequence={sequence} />
                </TableCell>
                <TableCell className={STICKY_ACTIONS_CELL}>
                  <div className="flex justify-end">
                    <SequenceActions quiet nowrap sequence={sequence} onAction={onAction} />
                  </div>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
