import type { Account } from "@althius/contracts";
import { Button, Checkbox, cn } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { Archive, ArchiveRestore } from "lucide-react";
import { ColumnFilterHeader } from "../../components/ColumnFilterHeader";
import type { ColumnFilters, ColumnValues } from "../../lib/column-filters";
import { distinctValues } from "../../lib/column-filters";
import { AccountLink, CommitteeStack, CompanyMark, FitLabel, HeatBadge } from "./account-parts";

export type AccountColumn = "company" | "fit" | "segment";

/** What each filterable column holds for an account, in the reader's words, so a filter can list it and apply it. */
export function useAccountColumns(): Record<AccountColumn, ColumnValues<Account>> {
  const { t } = useLingui();
  return {
    company: (account) => account.name,
    fit: (account) =>
      account.fit === "fit" ? t`Fit` : account.fit === "not_fit" ? t`Not a fit` : "",
    segment: (account) => account.segment ?? "",
  };
}

// The header stays put on vertical scroll and the company column on horizontal scroll.
const HEAD = "sticky top-0 z-2 bg-background text-xs font-normal text-muted-foreground";
const FIRST_HEAD = cn(HEAD, "left-0 z-3");
const FIRST_CELL = "sticky left-0 z-1 bg-background";

/** With `onArchive` each row offers Archive; with `onRestore` (the archived view) it offers Restore. */
export function AccountsTable({
  accounts,
  onArchive,
  onRestore,
  selection,
  filters,
}: {
  accounts: Account[];
  onArchive?: (account: Account) => void;
  onRestore?: (account: Account) => void;
  /** With it each row can be ticked, to act on several accounts at once. */
  selection?: { ids: ReadonlySet<string>; onChange: (ids: Set<string>) => void };
  /** With it the Company, Fit and Segment titles open a filter over the values those columns hold in `all`. */
  filters?: {
    /** Every account the table could show, so a filter keeps listing the values it has hidden. */
    all: readonly Account[];
    ticked: ColumnFilters;
    onChange: (column: AccountColumn, ticked: Set<string> | null) => void;
  };
}) {
  const { t } = useLingui();
  const columns = useAccountColumns();
  const title = (column: AccountColumn, label: string) =>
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
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selection?.ids);
    if (on) next.add(id);
    else next.delete(id);
    selection?.onChange(next);
  };
  const everyone =
    accounts.length > 0 && accounts.every((account) => selection?.ids.has(account.id));
  const actions = Boolean(onArchive ?? onRestore);
  return (
    <Table className="min-w-[52rem]">
      <TableHeader>
        <TableRow>
          <TableHead className={FIRST_HEAD}>
            <span className="flex items-center gap-2.5">
              {selection ? (
                <Checkbox
                  aria-label={t`Select all`}
                  checked={everyone}
                  onCheckedChange={(on) =>
                    selection.onChange(
                      on ? new Set(accounts.map((account) => account.id)) : new Set(),
                    )
                  }
                />
              ) : null}
              {title("company", t`Company`)}
            </span>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Heat</Trans>
          </TableHead>
          <TableHead className={HEAD}>{title("fit", t`Fit`)}</TableHead>
          <TableHead className={HEAD}>
            <Trans>Contacts</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Last signal</Trans>
          </TableHead>
          <TableHead className={HEAD}>{title("segment", t`Segment`)}</TableHead>
          <TableHead className={HEAD}>
            <Trans>Last contact</Trans>
          </TableHead>
          {actions ? (
            <TableHead className={HEAD}>
              <span className="sr-only">
                <Trans>Actions</Trans>
              </span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => (
          <TableRow key={account.id} className="h-11">
            <TableCell className={FIRST_CELL}>
              <span className="flex min-w-0 items-center gap-2.5">
                {selection ? (
                  <Checkbox
                    aria-label={t`Select ${account.name}`}
                    checked={selection.ids.has(account.id)}
                    onCheckedChange={(on) => toggle(account.id, on)}
                  />
                ) : null}
                <CompanyMark name={account.name} domain={account.domain} />
                <AccountLink
                  id={account.id}
                  name={account.name}
                  title={account.domain ?? undefined}
                />
              </span>
            </TableCell>
            <TableCell>
              <HeatBadge fit={account.fit} hotSignals={account.hotSignals} showEmpty />
            </TableCell>
            <TableCell>
              <FitLabel fit={account.fit} />
            </TableCell>
            <TableCell>
              <span className="flex items-center gap-2">
                <CommitteeStack names={account.committee} total={account.contactCount} />
                {account.contactCount > 0 ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {account.contactCount}
                  </span>
                ) : null}
              </span>
            </TableCell>
            <TableCell className="max-w-[18rem] truncate text-muted-foreground">
              {account.lastSignal?.phrase ?? "—"}
            </TableCell>
            <TableCell className="text-muted-foreground">{account.segment ?? "—"}</TableCell>
            <TableCell className="text-muted-foreground">
              {account.lastContactAt ? (
                new Date(account.lastContactAt).toLocaleDateString()
              ) : (
                <Trans>Never</Trans>
              )}
            </TableCell>
            {actions ? (
              <TableCell className="text-right">
                {onRestore ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t`Restore ${account.name}`}
                    onClick={() => onRestore(account)}
                  >
                    <ArchiveRestore strokeWidth={1.8} aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t`Archive ${account.name}`}
                    onClick={() => onArchive?.(account)}
                  >
                    <Archive strokeWidth={1.8} aria-hidden="true" />
                  </Button>
                )}
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
