import type { Signal } from "@althius/contracts";
import { effectiveSignalDate, signalWeight } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ExternalLink, Trash2 } from "lucide-react";
import { Fragment, useState } from "react";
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

/** Accepts only http(s) URLs so untrusted signal strings cannot inject javascript: or data: links. */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : null;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

function LinkifiedText({ text }: { text: string }) {
  const parts: Array<{ value: string; href?: string; trailing?: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ value: text.slice(cursor, index) });
    const raw = match[0];
    const trailing = TRAILING_PUNCTUATION.exec(raw)?.[0] ?? "";
    const clean = trailing ? raw.slice(0, -trailing.length) : raw;
    const href = safeExternalUrl(clean);
    parts.push(href ? { value: clean, href, trailing } : { value: raw });
    cursor = index + raw.length;
  }
  if (cursor < text.length) parts.push({ value: text.slice(cursor) });
  return (
    <>
      {parts.map((part, index) =>
        part.href ? (
          <Fragment key={index}>
            <a
              href={part.href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-link underline underline-offset-3 hover:opacity-80"
            >
              {part.value}
            </a>
            {part.trailing}
          </Fragment>
        ) : (
          <Fragment key={index}>{part.value}</Fragment>
        ),
      )}
    </>
  );
}

function sourceHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** How a signal counts today: in full for 15 days from real publication date, less after, and not at all from 60. */
function useFreshness(signal: Signal) {
  const { t } = useLingui();
  const weight = signalWeight(effectiveSignalDate(signal), new Date());
  if (weight >= 1) return { label: t`Recent`, tone: "text-success" };
  if (weight > 0) return { label: t`Older, counts less`, tone: "text-warning" };
  return { label: t`No longer counts`, tone: "text-muted-foreground" };
}

/** The proof of a signal: when it counts, where it came from, how sure it is, and the way to read it at the source. */
function Details({
  signal,
  onRemove,
  removing,
}: {
  signal: Signal;
  onRemove?: (id: string) => void;
  removing?: boolean;
}) {
  const { t, i18n } = useLingui();
  const freshness = useFreshness(signal);
  const evidenceHref = safeExternalUrl(signal.evidenceUrl);
  const sourceHref = !evidenceHref ? safeExternalUrl(signal.source) : null;
  const linkHref = evidenceHref ?? sourceHref;
  const sourceLabel = signal.source?.trim();
  const published = signal.publishedAt ? formatSignalDate(signal.publishedAt, i18n?.locale) : "";
  const confidence =
    typeof signal.confidence === "number"
      ? Math.round(Math.max(0, Math.min(1, signal.confidence)) * 100)
      : null;

  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
      <span className={`rounded-md border border-border px-1.5 py-0.5 ${freshness.tone}`}>
        {freshness.label}
      </span>
      <time dateTime={signal.firedAt} title={t`Collected`}>
        {formatSignalDate(signal.firedAt, i18n?.locale)}
      </time>
      {published ? <span>{t`Published ${published}`}</span> : null}
      {confidence !== null ? <span>{t`Confidence ${confidence}%`}</span> : null}
      {sourceLabel && (!linkHref || evidenceHref) ? <span>{sourceLabel}</span> : null}
      {linkHref ? (
        <a
          href={linkHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-link underline-offset-3 hover:underline"
        >
          <span>{evidenceHref ? sourceHostname(evidenceHref) : sourceLabel}</span>
          <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
        </a>
      ) : null}
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t`Remove signal`}
          disabled={removing}
          onClick={() => onRemove(signal.id)}
          className="ml-auto h-6 w-6 text-muted-foreground hover:text-destructive"
        >
          <Trash2 size={13} aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

/** The newest signal in the foreground and, below it, the older ones. */
export function AccountSignals({
  signals,
  onRemove,
}: {
  signals: Signal[];
  onRemove?: (id: string) => Promise<void> | void;
}) {
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [latest, ...history] = signals;
  if (!latest) {
    return (
      <SectionEmpty>
        <Trans>No signals</Trans>
      </SectionEmpty>
    );
  }
  const handleRemove = onRemove
    ? (id: string) => {
        setRemovingId(id);
        void Promise.resolve(onRemove(id)).finally(() =>
          setRemovingId((current) => (current === id ? null : current)),
        );
      }
    : undefined;
  return (
    <>
      <article className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3.5">
        <p className="text-base">
          <LinkifiedText text={latest.phrase} />
        </p>
        {latest.snippet ? (
          <blockquote className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <LinkifiedText text={latest.snippet} />
          </blockquote>
        ) : null}
        <Details signal={latest} onRemove={handleRemove} removing={removingId === latest.id} />
      </article>
      {history.length > 0 ? (
        <ol className="flex flex-col gap-3 border-l border-border pl-4">
          {history.map((signal) => (
            <li key={signal.id} className="flex flex-col gap-1">
              <p className="text-sm">
                <LinkifiedText text={signal.phrase} />
              </p>
              {signal.snippet ? (
                <blockquote className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  <LinkifiedText text={signal.snippet} />
                </blockquote>
              ) : null}
              <Details
                signal={signal}
                onRemove={handleRemove}
                removing={removingId === signal.id}
              />
            </li>
          ))}
        </ol>
      ) : null}
    </>
  );
}
