import type { Signal } from "@althius/contracts";
import { Trans } from "@lingui/react/macro";
import { SectionEmpty } from "./account-section";

function Details({ signal }: { signal: Signal }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
      <span className="rounded-md border border-border px-1.5 py-0.5">
        {signal.valid ? <Trans>Valid</Trans> : <Trans>Expired</Trans>}
      </span>
      <time dateTime={signal.firedAt}>{new Date(signal.firedAt).toLocaleDateString()}</time>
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
