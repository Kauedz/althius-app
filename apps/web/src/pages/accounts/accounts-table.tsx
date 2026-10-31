import { Trans } from "@lingui/react/macro";
import type { Account } from "@rakazo/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web/components/ui/table";
import { CommitteeStack, CompanyMark, FitLabel, SignalBadge, useStageLabel } from "./account-parts";

export function AccountsTable({ accounts }: { accounts: Account[] }) {
  const stageLabel = useStageLabel();
  return (
    <Table className="min-w-[44rem]">
      <TableHeader>
        <TableRow>
          <TableHead>
            <Trans>Company</Trans>
          </TableHead>
          <TableHead>
            <Trans>Stage</Trans>
          </TableHead>
          <TableHead>
            <Trans>Signals</Trans>
          </TableHead>
          <TableHead>
            <Trans>Fit</Trans>
          </TableHead>
          <TableHead>
            <Trans>Committee</Trans>
          </TableHead>
          <TableHead>
            <Trans>Last signal</Trans>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => (
          <TableRow key={account.id}>
            <TableCell>
              <span className="flex min-w-0 items-center gap-2.5">
                <CompanyMark name={account.name} />
                <span className="truncate font-medium" title={account.domain ?? undefined}>
                  {account.name}
                </span>
              </span>
            </TableCell>
            <TableCell>{stageLabel(account.stage)}</TableCell>
            <TableCell>
              <SignalBadge count={account.hotSignals} />
            </TableCell>
            <TableCell>
              <FitLabel fit={account.fit} />
            </TableCell>
            <TableCell>
              <CommitteeStack names={account.committee} total={account.contactCount} />
            </TableCell>
            <TableCell className="max-w-[18rem] truncate text-muted-foreground">
              {account.lastSignal?.phrase ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
