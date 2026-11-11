import type { Signal } from "@althius/contracts";
import { Trans, useLingui } from "@lingui/react/macro";
import { SectionEmpty } from "./account-section";

/**
 * Formats an ISO timestamp or date string in the user's local timezone.
 * If the string is a pure date without time (e.g. YYYY-MM-DD), it is treated
 * as a local date so it does not shift to the previous day in timezones behind UTC.
 */
export function formatSignalDate(iso: string, locale?: string): string {
  if (!iso) return "";
  const trimmed = iso.trim();
  const pureDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (pureDateMatch) {
    const [, year, month, day] = pureDateMatch;
    const local = new Date(Number(year), Number(month) - 1, Number(day));
    return new Intl.DateTimeFormat(locale || undefined, { dateStyle: "short" }).format(local);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale || undefined, { dateStyle: "short" }).format(date);
}

function Details({ signal }: { signal: Signal }) {
  const { i18n } = useLingui();
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
      <span className="rounded-md border border-border px-1.5 py-0.5">
        {signal.valid ? <Trans>Valid</Trans> : <Trans>Expired</Trans>}
      </span>
      <time dateTime={signal.firedAt}>{formatSignalDate(signal.firedAt, i18n?.locale)}</time>
      {signal.source ? <span>{signal.source}</span> : null}
    </div>
  );
}

/** The newest signal in the foreground and, below it, the older ones. */
export function AccountSignals({ signals }: { signals: Signal[] }) {
  const [latest, ...history] = signals;
  if (!latest) {
    return (
      <SectionEmpty>
        <Trans>No signals</Trans>
      </SectionEmpty>
    );
  }
  return (
    <>
      <article className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3.5">
        <p className="text-base">{latest.phrase}</p>
        <Details signal={latest} />
      </article>
      {history.length > 0 ? (
        <ol className="flex flex-col gap-3 border-l border-border pl-4">
          {history.map((signal) => (
            <li key={signal.id} className="flex flex-col gap-1">
              <p className="text-sm">{signal.phrase}</p>
              <Details signal={signal} />
            </li>
          ))}
        </ol>
      ) : null}
    </>
  );
}
