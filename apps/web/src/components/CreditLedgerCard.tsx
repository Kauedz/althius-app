import { Button } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import type { CreditLedgerView } from "../lib/credit-ledger";
import { SettingsSectionHeading } from "./SettingsSectionHeading";

type CreditLedgerCardProps = Omit<CreditLedgerView, "loadMore"> & { onLoadMore: () => void };

export function CreditLedgerCard({
  items,
  nextCursor,
  isLoading,
  isError,
  isFetchingNextPage,
  onLoadMore,
}: CreditLedgerCardProps) {
  const { t, i18n } = useLingui();
  const label = (key: string) => {
    switch (key) {
      case "grant":
        return t`Credit top-up`;
      case "refund":
        return t`Refund`;
      case "allowance.set":
        return t`Monthly allowance changed`;
      case "allowance.default":
        return t`Monthly allowance reset to default`;
      case "enrich.person":
        return t`Person enrichment`;
      case "enrich.company":
        return t`Company enrichment`;
      case "enrich.email":
        return t`Email enrichment`;
      case "enrich.committee_member":
        return t`Buying committee enrichment`;
      case "signal.source":
        return t`Signal check`;
      case "signal.probe":
        return t`Signal probe`;
      case "discovery.search":
        return t`Company discovery`;
      case "spend":
        return t`Credit spent`;
      default:
        return key;
    }
  };
  const when = new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" });
  const signed = new Intl.NumberFormat(i18n.locale, { signDisplay: "exceptZero" });
  const showBot = items.some((item) => item.botName);
  return (
    <section data-testid="credit-ledger" className="mt-6">
      <div className="mb-3 flex items-center gap-2">
        <SettingsSectionHeading className="mb-0">
          <Trans>Credit history</Trans>
        </SettingsSectionHeading>
      </div>
      <div className="ui-card px-2">
        {isLoading ? (
          <div role="status" aria-label={t`Loading credit history`} className="px-2 py-3">
            <span className="sr-only">{t`Loading credit history`}</span>
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-6 py-2">
                <div className="h-3 w-32 animate-pulse rounded bg-muted" />
                <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
                <div className="h-3 w-12 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : isError && items.length === 0 ? (
          <p role="alert" className="px-2 py-6 text-center text-[13px] text-destructive">
            <Trans>Could not load credit history</Trans>
          </p>
        ) : items.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-muted-foreground">
            <Trans>No credit movements yet.</Trans>
          </p>
        ) : (
          <Table className="text-[13.5px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-muted-foreground">
                  <Trans>Date</Trans>
                </TableHead>
                <TableHead className="text-muted-foreground">
                  <Trans>Description</Trans>
                </TableHead>
                {showBot ? (
                  <TableHead className="text-muted-foreground">
                    <Trans>Bot</Trans>
                  </TableHead>
                ) : null}
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Credits</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id} className="hover:bg-transparent">
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {when.format(new Date(item.at))}
                  </TableCell>
                  <TableCell>{label(item.description)}</TableCell>
                  {showBot ? <TableCell>{item.botName ?? ""}</TableCell> : null}
                  <TableCell
                    className={`text-right tabular-nums ${
                      item.credits < 0 ? "text-muted-foreground" : "text-foreground"
                    }`}
                  >
                    {signed.format(item.credits)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {nextCursor ? (
          <div className="px-2 py-3">
            <Button
              variant="outline"
              size="sm"
              onClick={onLoadMore}
              disabled={isFetchingNextPage}
              aria-label={t`Load more`}
            >
              <Trans>Load more</Trans>
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
