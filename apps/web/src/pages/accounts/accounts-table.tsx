import type { Account } from "@althius/contracts";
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
import { Archive, ArchiveRestore } from "lucide-react";
import { AccountLink, CommitteeStack, CompanyMark, FitLabel, HeatBadge } from "./account-parts";

// The header stays put on vertical scroll and the company column on horizontal scroll.
const HEAD = "sticky top-0 z-2 bg-background text-xs font-normal text-muted-foreground";
const FIRST_HEAD = cn(HEAD, "left-0 z-3");
const FIRST_CELL = "sticky left-0 z-1 bg-background";

/** With `onArchive` each row offers Archive; with `onRestore` (the archived view) it offers Restore. */
export function AccountsTable({
  accounts,
  onArchive,
  onRestore,
}: {
  accounts: Account[];
  onArchive?: (account: Account) => void;
  onRestore?: (account: Account) => void;
}) {
  const { t } = useLingui();
  const actions = Boolean(onArchive ?? onRestore);
  return (
    <Table className="min-w-[52rem]">
      <TableHeader>
        <TableRow>
          <TableHead className={FIRST_HEAD}>
            <Trans>Company</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Heat</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Fit</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Contacts</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Last signal</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Segment</Trans>
          </TableHead>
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
