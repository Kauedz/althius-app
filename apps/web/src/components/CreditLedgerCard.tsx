import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import { Building2, Coins, Radar, RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import type { CreditLedgerView } from "../lib/credit-ledger";
import { SettingsSectionHeading } from "./SettingsSectionHeading";

/** What kind of movement a ledger key is, as the icon beside it. */
function iconFor(key: string): LucideIcon {
  if (key.startsWith("discovery") || key.startsWith("descoberta")) return Building2;
  if (key.startsWith("signal")) return Radar;
  if (key.startsWith("enrich")) return Sparkles;
  if (key === "refund") return RotateCcw;
  if (key.startsWith("allowance")) return SlidersHorizontal;
  return Coins;
}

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
      case "signal.check":
        return t`Companies checked for signals`;
      case "signal.source":
        return t`Signal check`;
      case "signal.probe":
        return t`Signal probe`;
      case "discovery.search":
        return t`Company discovery`;
      case "descoberta.add":
        return t`Companies added to accounts`;
      case "spend":
        return t`Credit spent`;
      default:
        return key;
    }
  };
  const day = new Intl.DateTimeFormat(i18n.locale, { dateStyle: "long" });
  const time = new Intl.DateTimeFormat(i18n.locale, { timeStyle: "short" });
  const signed = new Intl.NumberFormat(i18n.locale, { signDisplay: "exceptZero" });
  // Newest first, as the server sends them, grouped by the day they happened.
  const days: Array<{ key: string; label: string; items: typeof items }> = [];
  for (const item of items) {
    const at = new Date(item.at);
    const key = `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
    const last = days.at(-1);
    if (last?.key === key) last.items.push(item);
    else days.push({ key, label: day.format(at), items: [item] });
  }
  return (
    <section data-testid="credit-ledger" className="mt-6">
      <div className="mb-3 flex items-center gap-2">
        <SettingsSectionHeading className="mb-0">
          <Trans>Credit history</Trans>
        </SettingsSectionHeading>
      </div>
      <div className="ui-card overflow-hidden">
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
          <div>
            {days.map((group) => (
              <div key={group.key}>
                <h4 className="bg-muted/40 px-4 py-1.5 text-[12px] font-normal text-muted-foreground">
                  {group.label}
                </h4>
                <ul className="divide-y divide-border/50">
                  {group.items.map((item) => {
                    const Icon = iconFor(item.description);
                    return (
                      <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-[14px] text-foreground">
                            {label(item.description)}
                          </span>
                          <span className="truncate text-[12.5px] text-muted-foreground tabular-nums">
                            {time.format(new Date(item.at))}
                            {item.botName ? ` · ${item.botName}` : ""}
                          </span>
                        </span>
                        <span
                          className={`text-[14px] font-medium tabular-nums ${
                            item.credits > 0 ? "text-success" : "text-foreground"
                          }`}
                        >
                          {signed.format(item.credits)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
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
