import type { SignalType } from "@althius/core/signal-catalog";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { CompanyMark } from "../accounts/account-parts";
import { SignalCover } from "./signal-cover";
import type { Detection } from "./signal-shelves";

/** The latest companies a signal detected in the workspace, or a short note that there are none yet. */
function RecentDetections({ detections }: { detections: Detection[] }) {
  const { t } = useLingui();
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-background/75 p-4 backdrop-blur-md">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-label tracking-wide uppercase">
          <Trans>Latest companies detected</Trans>
        </h3>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-label tracking-wide whitespace-nowrap uppercase">
          <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-primary" />
          <Trans>Live</Trans>
        </span>
      </div>
      {detections.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          <Trans>No company detected yet</Trans>
        </p>
      ) : (
        <ul aria-label={t`Latest companies detected`} className="flex flex-col">
          {detections.map((detection) => (
            <li
              key={detection.accountId}
              className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0"
            >
              <CompanyMark name={detection.name} domain={detection.domain} className="size-8" />
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <Link
                  to={`/app/contas/${detection.accountId}`}
                  className="truncate text-sm hover:text-primary hover:underline"
                >
                  {detection.name}
                </Link>
                <span className="truncate text-xs text-muted-foreground" title={detection.phrase}>
                  {detection.phrase}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {new Date(detection.firedAt).toLocaleDateString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The top of the page: the signal of the week on its animated cover, beside the companies detected last. */
export function SignalOfTheWeek({
  type,
  active,
  detections,
  onOpen,
}: {
  type: SignalType;
  active: number;
  detections: Detection[];
  onOpen: (type: SignalType) => void;
}) {
  const { t } = useLingui();
  return (
    <section
      aria-label={t`Signal of the week: ${type.name}`}
      className="overflow-hidden rounded-xl"
    >
      <SignalCover id={type.id} className="min-h-80">
        <div aria-hidden="true" className="signal-glow" />
        <div className="grid gap-6 p-6 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:p-10">
          <div className="flex min-w-0 flex-col justify-end gap-4">
            <span className="inline-flex items-center gap-2 text-label tracking-wide uppercase">
              <Sparkles strokeWidth={1.8} className="size-3.5 text-brand-warm" aria-hidden="true" />
              <Trans>Signal of the week</Trans>
            </span>
            <h2 className="text-4xl font-light tracking-wide uppercase md:text-5xl">{type.name}</h2>
            <p className="max-w-md text-base">{type.description}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => onOpen(type)}>
                <Trans>See the signal</Trans>
              </Button>
              <span className="text-label tracking-wide uppercase">
                {active === 1 ? t`${active} active monitor` : t`${active} active monitors`}
              </span>
            </div>
          </div>
          <RecentDetections detections={detections} />
        </div>
      </SignalCover>
    </section>
  );
}
