import type { Account, AssignableAccountStage } from "@althius/contracts";
import { Button, Checkbox, cn, RevealTableRow } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { Archive, ArchiveRestore, MapPinOff } from "lucide-react";
import { memo, useCallback, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ColumnFilterHeader } from "../../components/ColumnFilterHeader";
import type { ColumnFilters, ColumnValues } from "../../lib/column-filters";
import { distinctValues } from "../../lib/column-filters";
import {
  CommitteeStack,
  CompanyMark,
  FitLabel,
  SignalScoreGauge,
  useStageLabel,
} from "./account-parts";
import { OwnerPicker, StagePicker } from "./account-pickers";
import { ACTIONS_CELL, ACTIONS_HEAD, FIRST_CELL, FIRST_HEAD, HEAD } from "./table-style";

export type AccountColumn = "company" | "fit" | "stage" | "owner" | "segment";

/** What each filterable column holds for an account, in the reader's words, so a filter can list it and apply it. */
export function useAccountColumns(): Record<AccountColumn, ColumnValues<Account>> {
  const { t } = useLingui();
  const stageLabel = useStageLabel();
  return useMemo(
    () => ({
      company: (account) => account.name,
      fit: (account) =>
        account.fit === "fit" ? t`Fit` : account.fit === "not_fit" ? t`Not a fit` : "",
      stage: (account) => stageLabel(account.stage),
      owner: (account) => account.assignedUserName?.trim() || t`Unassigned`,
      segment: (account) => account.segment ?? "",
    }),
    [t, stageLabel],
  );
}

const AccountTableRow = memo(function AccountTableRow({
  index,
  account,
  fromPath,
  selected,
  selectable,
  onToggleSelect,
  onOpenAccount,
  onRowClick,
  onRowHover,
  companyLinked,
  workflow,
  isSelectedRow,
  missingPin,
  onMove,
  onWin,
  members,
  canTransfer,
  onTransfer,
  actions,
  onArchive,
  onRestore,
}: {
  index: number;
  account: Account;
  fromPath: string;
  selected: boolean;
  selectable: boolean;
  onToggleSelect: (id: string, on: boolean) => void;
  onOpenAccount: (id: string) => void;
  onRowClick?: ((account: Account) => void) | undefined;
  onRowHover?: ((id: string | undefined) => void) | undefined;
  companyLinked: boolean;
  workflow: "account" | "discovery";
  isSelectedRow: boolean;
  missingPin: boolean;
  onMove?: ((accountId: string, stage: AssignableAccountStage) => void | Promise<void>) | undefined;
  onWin?: ((accountId: string, won: boolean) => void | Promise<void>) | undefined;
  members: ReadonlyArray<{ userId: string; name: string }>;
  canTransfer: boolean;
  onTransfer?: ((accountId: string, assignedUserId: string) => void | Promise<void>) | undefined;
  actions: boolean;
  onArchive?: ((account: Account) => void) | undefined;
  onRestore?: ((account: Account) => void) | undefined;
}) {
  const { t } = useLingui();
  const handleMove = useCallback(
    (stage: AssignableAccountStage) => onMove?.(account.id, stage),
    [onMove, account.id],
  );
  const handleWin = useCallback((won: boolean) => onWin?.(account.id, won), [onWin, account.id]);
  const handleTransfer = useCallback(
    (userId: string) => onTransfer?.(account.id, userId),
    [onTransfer, account.id],
  );

  return (
    <RevealTableRow
      index={index}
      className="h-11 cursor-pointer"
      data-state={isSelectedRow ? "selected" : undefined}
      onMouseEnter={onRowHover ? () => onRowHover(account.id) : undefined}
      onMouseLeave={onRowHover ? () => onRowHover(undefined) : undefined}
      onClick={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest("button, input, a, [role='checkbox'], [role='menuitem']")) {
          return;
        }
        if (onRowClick) {
          onRowClick(account);
          return;
        }
        onOpenAccount(account.id);
      }}
    >
      <TableCell className={FIRST_CELL}>
        <span className="flex min-w-0 items-center gap-2.5">
          {selectable ? (
            <Checkbox
              aria-label={t`Select ${account.name}`}
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onCheckedChange={(on) => onToggleSelect(account.id, on)}
            />
          ) : null}
          <CompanyMark name={account.name} domain={account.domain} />
          {companyLinked ? (
            <Link
              to={`/app/contas/${account.id}`}
              state={{ from: fromPath }}
              title={account.domain ?? account.name}
              className="truncate font-medium hover:underline"
            >
              {account.name}
            </Link>
          ) : (
            <span className="truncate font-medium" title={account.domain ?? account.name}>
              {account.name}
            </span>
          )}
          {missingPin ? (
            <MapPinOff
              role="img"
              aria-label={t`Not on the map`}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          ) : null}
        </span>
      </TableCell>
      <TableCell>
        <SignalScoreGauge score={account.signalScore ?? 0} />
      </TableCell>
      <TableCell>
        <FitLabel fit={account.fit} />
      </TableCell>
      <TableCell>
        {workflow === "discovery" ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <StagePicker
            account={account}
            onMove={onMove ? handleMove : undefined}
            onWin={onWin ? handleWin : undefined}
          />
        )}
      </TableCell>
      <TableCell>
        {workflow === "discovery" ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <OwnerPicker
            account={account}
            members={members}
            canTransfer={canTransfer}
            onTransfer={onTransfer ? handleTransfer : undefined}
          />
        )}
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
      <TableCell
        className="truncate text-muted-foreground"
        title={account.lastSignal?.phrase ?? undefined}
      >
        {account.lastSignal?.phrase ?? "—"}
      </TableCell>
      <TableCell className="truncate text-muted-foreground" title={account.segment ?? undefined}>
        {account.segment ?? "—"}
      </TableCell>
      <TableCell className="truncate text-muted-foreground">
        {account.lastContactAt ? (
          new Date(account.lastContactAt).toLocaleDateString()
        ) : (
          <Trans>Never</Trans>
        )}
      </TableCell>
      {actions ? (
        <TableCell className={ACTIONS_CELL}>
          {onRestore ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Restore ${account.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onRestore(account);
              }}
            >
              <ArchiveRestore strokeWidth={1.8} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Archive ${account.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onArchive?.(account);
              }}
            >
              <Archive strokeWidth={1.8} aria-hidden="true" />
            </Button>
          )}
        </TableCell>
      ) : null}
    </RevealTableRow>
  );
});

const EMPTY_MEMBERS: ReadonlyArray<{ userId: string; name: string }> = [];

/** With `onArchive` each row offers Archive; with `onRestore` (the archived view) it offers Restore. */
export function AccountsTable({
  accounts,
  onArchive,
  onRestore,
  onMove,
  onWin,
  onTransfer,
  members = EMPTY_MEMBERS,
  canTransfer,
  selection,
  filters,
  onRowClick,
  companyLinked = true,
  workflow = "account",
  selectedId,
  onRowHover,
  pinned,
}: {
  accounts: Account[];
  onArchive?: (account: Account) => void;
  onRestore?: (account: Account) => void;
  onMove?: (accountId: string, stage: AssignableAccountStage) => void | Promise<void>;
  onWin?: (accountId: string, won: boolean) => void | Promise<void>;
  onTransfer?: (accountId: string, assignedUserId: string) => void | Promise<void>;
  members?: ReadonlyArray<{ userId: string; name: string }>;
  canTransfer?: (account: Account) => boolean;
  /** With it each row can be ticked, to act on several accounts at once. */
  selection?: { ids: ReadonlySet<string>; onChange: (ids: Set<string>) => void };
  /** With it the Company, Fit, Stage, Owner and Segment titles open a filter over the values those columns hold in `all`. */
  filters?: {
    /** Every account the table could show, so a filter keeps listing the values it has hidden. */
    all: readonly Account[];
    ticked: ColumnFilters;
    onChange: (column: AccountColumn, ticked: Set<string> | null) => void;
  };
  /** Opens the row instead of the account page, when this list is not the accounts book itself. */
  onRowClick?: (account: Account) => void;
  /** When false, the company name is not a link to the account page. */
  companyLinked?: boolean;
  /** Discovery rows show the same columns, with empty stage and owner until the company is an account. */
  workflow?: "account" | "discovery";
  selectedId?: string | undefined;
  onRowHover?: (id: string | undefined) => void;
  /** When set, companies missing a pin are marked as not on the map. */
  pinned?: ReadonlySet<string>;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = `${location.pathname}${location.search}`;
  const columns = useAccountColumns();

  const filterValues = useMemo(() => {
    if (!filters) return null;
    return {
      company: distinctValues(filters.all, columns.company),
      fit: distinctValues(filters.all, columns.fit),
      stage: distinctValues(filters.all, columns.stage),
      owner: distinctValues(filters.all, columns.owner),
      segment: distinctValues(filters.all, columns.segment),
    };
  }, [filters?.all, columns]);

  const title = (column: AccountColumn, label: string) =>
    filters && filterValues ? (
      <ColumnFilterHeader
        label={label}
        values={filterValues[column]}
        ticked={filters.ticked[column]}
        onChange={(ticked) => filters.onChange(column, ticked)}
      />
    ) : (
      label
    );

  const selectionIds = selection?.ids;
  const onSelectionChange = selection?.onChange;
  const toggle = useCallback(
    (id: string, on: boolean) => {
      const next = new Set(selectionIds);
      if (on) next.add(id);
      else next.delete(id);
      onSelectionChange?.(next);
    },
    [selectionIds, onSelectionChange],
  );
  const openAccount = useCallback((id: string) => navigate(`/app/contas/${id}`), [navigate]);

  const everyone =
    accounts.length > 0 && accounts.every((account) => selection?.ids.has(account.id));
  const actions = Boolean(onArchive ?? onRestore);
  const selectable = Boolean(selection);
  return (
    <Table className="w-full table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className={cn(FIRST_HEAD, "w-[19%] min-w-[10rem]")}>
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
          <TableHead className={cn(HEAD, "w-[6%] min-w-[3.5rem]")}>
            <Trans>Heat</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[7%] min-w-[3.75rem]")}>
            {title("fit", t`Fit`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[12%] min-w-[7rem]")}>
            {title("stage", t`Stage`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[13%] min-w-[7.5rem]")}>
            {title("owner", t`Owner`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[8%] min-w-[4.5rem]")}>
            <Trans>Contacts</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[16%] min-w-[7rem]")}>
            <Trans>Last signal</Trans>
          </TableHead>
          <TableHead className={cn(HEAD, "w-[10%] min-w-[5rem]")}>
            {title("segment", t`Segment`)}
          </TableHead>
          <TableHead className={cn(HEAD, "w-[9%] min-w-[5rem]")}>
            <Trans>Last contact</Trans>
          </TableHead>
          {actions ? (
            <TableHead className={cn(ACTIONS_HEAD, "w-14")}>
              <span className="sr-only">
                <Trans>Actions</Trans>
              </span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account, index) => (
          <AccountTableRow
            key={account.id}
            index={index}
            account={account}
            fromPath={fromPath}
            selected={Boolean(selectionIds?.has(account.id))}
            selectable={selectable}
            onToggleSelect={toggle}
            onOpenAccount={openAccount}
            onRowClick={onRowClick}
            onRowHover={onRowHover}
            companyLinked={companyLinked}
            workflow={workflow}
            isSelectedRow={selectedId === account.id}
            missingPin={Boolean(pinned && !pinned.has(account.id))}
            onMove={onMove}
            onWin={onWin}
            members={members}
            canTransfer={Boolean(canTransfer?.(account))}
            onTransfer={onTransfer}
            actions={actions}
            onArchive={onArchive}
            onRestore={onRestore}
          />
        ))}
      </TableBody>
    </Table>
  );
}
