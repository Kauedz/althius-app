import { Trans } from "@lingui/react/macro";
import type { Account } from "@rakazo/contracts";
import { cn } from "@rakazo/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web/components/ui/table";
import { CommitteeStack, CompanyMark, FitLabel, SignalBadge } from "./account-parts";

// The header stays put on vertical scroll and the company column on horizontal scroll.
const HEAD = "sticky top-0 z-2 bg-background text-xs font-normal text-muted-foreground";
const FIRST_HEAD = cn(HEAD, "left-0 z-3");
const FIRST_CELL = "sticky left-0 z-1 bg-background";

export function AccountsTable({ accounts }: { accounts: Account[] }) {
  return (
    <Table className="min-w-[52rem]">
      <TableHeader>
        <TableRow>
          <TableHead className={FIRST_HEAD}>
            <Trans>Company</Trans>
          </TableHead>
          <TableHead className={HEAD}>
            <Trans>Hot</Trans>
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
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => (
          <TableRow key={account.id} className="h-11">
            <TableCell className={FIRST_CELL}>
              <span className="flex min-w-0 items-center gap-2.5">
                <CompanyMark name={account.name} />
                <span className="truncate font-medium" title={account.domain ?? undefined}>
                  {account.name}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <SignalBadge count={account.hotSignals} />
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
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
