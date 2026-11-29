import type { Sequence, SequenceStatus } from "@althius/contracts";
import { Button, ToggleGroup, ToggleGroupItem } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { EmptyState, ToolbarSearch } from "../../components/list-toolbar";
import type { ColumnFilters } from "../../lib/column-filters";
import { filterByColumns, filteredColumns, withColumnFilter } from "../../lib/column-filters";
import { useSpaceQueries } from "../../lib/query";
import { rpc } from "../../lib/rpc";
import { useSenderAccounts } from "../../lib/sequences/use-sender-accounts";
import {
  useAccountChoices,
  useSequenceContext,
  useSequences,
} from "../../lib/sequences/use-sequences";
import { NewSequenceDialog } from "./new-sequence-dialog";
import { SenderAccounts } from "./sender-accounts";
import { SequenceAgenda } from "./sequence-agenda";
import type { SequenceColumn } from "./sequences-table";
import { SequencesTable, useSequenceColumns } from "./sequences-table";

const ORDER: SequenceStatus[] = ["proposed", "active", "paused", "ended"];

type SequenceDivision = "all" | "to_approve" | "running" | "completed" | "ended";

function matchesDivision(sequence: Sequence, division: SequenceDivision): boolean {
  if (division === "all") return true;
  if (division === "to_approve") return sequence.status === "proposed";
  if (division === "running") return sequence.status === "active" || sequence.status === "paused";
  if (division === "completed") {
    return (
      sequence.status === "ended" &&
      (sequence.endedBy === "completed" || sequence.endedBy === "meeting")
    );
  }
  return (
    sequence.status === "ended" &&
    sequence.endedBy !== "completed" &&
    sequence.endedBy !== "meeting"
  );
}

/** Workspace sequences organized by lifecycle divisions in a table matching Accounts. */
export function SequencesPage() {
  const { t } = useLingui();
  const { sequences, loading, error, act, create } = useSequences();
  const accounts = useAccountChoices();
  const senders = useSenderAccounts();
  const queryClient = useQueryClient();
  const queries = useSpaceQueries();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [creatingAccountId, setCreatingAccountId] = useState("");
  const [query, setQuery] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const columns = useSequenceColumns();

  const rawTab = params.get("tab");
  const division: SequenceDivision =
    rawTab === "to_approve" || rawTab === "running" || rawTab === "completed" || rawTab === "ended"
      ? rawTab
      : "all";

  const activeAccountId = creating ? creatingAccountId || accounts[0]?.id : undefined;
  const { contacts: dialogContacts } = useSequenceContext(activeAccountId);

  const sorted = useMemo(
    () => [...sequences].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)),
    [sequences],
  );
  const inDivision = useMemo(
    () => sorted.filter((seq) => matchesDivision(seq, division)),
    [sorted, division],
  );
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return inDivision;
    return inDivision.filter(
      (seq) =>
        seq.name.toLowerCase().includes(q) ||
        seq.accountName.toLowerCase().includes(q) ||
        (seq.ownerName ?? "").toLowerCase().includes(q) ||
        (seq.createdByName ?? "").toLowerCase().includes(q),
    );
  }, [inDivision, query]);
  const shown = useMemo(
    () => filterByColumns(searched, columnFilters, columns),
    [searched, columnFilters, columns],
  );

  const counts = useMemo(
    () => ({
      all: sorted.length,
      to_approve: sorted.filter((s) => matchesDivision(s, "to_approve")).length,
      running: sorted.filter((s) => matchesDivision(s, "running")).length,
      completed: sorted.filter((s) => matchesDivision(s, "completed")).length,
      ended: sorted.filter((s) => matchesDivision(s, "ended")).length,
    }),
    [sorted],
  );
  const DIVISIONS: [SequenceDivision, string][] = [
    ["all", t`All`],
    ["to_approve", t`To approve`],
    ["running", t`In cadence`],
    ["completed", t`Completed`],
    ["ended", t`Ended`],
  ];
  const activeFilterCount = filteredColumns(columnFilters);
  const resetFilters = () => {
    setQuery("");
    setColumnFilters({});
  };

  function setDivision(next: SequenceDivision) {
    const updated = new URLSearchParams(params);
    if (next === "all") updated.delete("tab");
    else updated.set("tab", next);
    setParams(updated, { replace: true });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pb-6">
      <SenderAccounts
        accounts={senders.accounts}
        onConnect={senders.connect}
        onDisconnect={senders.disconnect}
        bridged={senders.bridged}
        bridge={senders.bridge}
        onBridgeConnected={() => void senders.reload()}
      />
      <SequenceAgenda sequences={sequences} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
        <ToggleGroup
          aria-label={t`View`}
          value={[division]}
          onValueChange={([next]) => {
            if (next) setDivision(next as SequenceDivision);
          }}
          className="rounded-full border border-border/60 bg-muted/60 p-1"
        >
          {DIVISIONS.map(([value, label]) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="rounded-full text-[13px] aria-pressed:bg-panel aria-pressed:shadow-sm"
            >
              {label} ({counts[value]})
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <ToolbarSearch
            aria-label={t`Search sequences`}
            placeholder={t`Search`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {inDivision.length > 0 ? (
            <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
              {shown.length !== inDivision.length
                ? t`${shown.length} of ${inDivision.length} sequences`
                : inDivision.length === 1
                  ? t`${inDivision.length} sequence`
                  : t`${inDivision.length} sequences`}
            </span>
          ) : null}
          {activeFilterCount > 0 || query.trim() ? (
            <Button variant="ghost" className="h-9 rounded-full" onClick={resetFilters}>
              <Trans>Clear filters</Trans>
            </Button>
          ) : null}
          <Button className="h-9 rounded-full" onClick={() => setCreating(true)}>
            <Plus strokeWidth={1.8} className="size-4" aria-hidden="true" />
            <Trans>New sequence</Trans>
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Couldn't load the sequences</Trans>
        </p>
      ) : !loading && sorted.length === 0 ? (
        <EmptyState
          hand
          icon={<Send aria-hidden="true" />}
          title={<Trans>No sequences yet</Trans>}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
          <SequencesTable
            sequences={shown}
            onAction={act}
            onResetFilters={activeFilterCount > 0 || query.trim() ? resetFilters : undefined}
            filters={{
              all: inDivision,
              ticked: columnFilters,
              onChange: (column: SequenceColumn, ticked) =>
                setColumnFilters((prev) => withColumnFilter(prev, column, ticked)),
            }}
          />
        </div>
      )}

      <NewSequenceDialog
        open={creating}
        onOpenChange={(open) => {
          setCreating(open);
          if (!open) setCreatingAccountId("");
        }}
        accounts={accounts}
        contacts={dialogContacts}
        onAccountChange={setCreatingAccountId}
        onValidateWhatsapp={
          rpc.senderAccounts?.validateWhatsapp
            ? async (phone, contactId) => {
                const result = await rpc.senderAccounts.validateWhatsapp({ phone, contactId });
                // The answer is kept on the contact: who can be reached is read again.
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
                  queryClient.invalidateQueries({ queryKey: queries.contacts.list.key() }),
                ]);
                return result;
              }
            : undefined
        }
        onCreate={async (input) => {
          const created = await create(input);
          navigate(`/app/sequencias/${created.id}`);
        }}
      />
    </div>
  );
}
