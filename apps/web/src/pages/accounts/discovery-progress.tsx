import type { Round } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { discoveryBrandPhraseAt } from "../../lib/discovery/brand-phrases";

export function DiscoveryProgress({
  round,
  waiting,
  nowMs,
  analyzed,
  approved,
  rejected,
  pending,
}: {
  round: Round | null;
  waiting: boolean;
  nowMs: number;
  analyzed: number;
  approved: number;
  rejected: number;
  pending: number;
}) {
  const { t } = useLingui();
  const stats = round?.lastRunStats;
  const delivered = stats?.added ?? approved;
  const requested = stats?.requested ?? 0;
  const limited = stats?.creditsLimited === true;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
        <span>
          <Trans>Candidatas analisadas</Trans> {analyzed}
        </span>
        <span>
          <Trans>Aprovadas</Trans> {approved}
        </span>
        <span>
          <Trans>Reprovadas</Trans> {rejected}
        </span>
        <span>
          <Trans>Pendentes</Trans> {pending}
        </span>
      </div>
      {waiting ? (
        <p
          className="text-xs text-muted-foreground"
          role="status"
          data-testid="discovery-brand-phrase"
        >
          {discoveryBrandPhraseAt(nowMs)}
        </p>
      ) : null}
      {limited && !waiting ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t`Credits ran out mid-search. We delivered ${delivered} qualified companies of ${requested} requested. Add credits to continue.`}
        </p>
      ) : null}
    </div>
  );
}

export function DiscoveryResultTabs({
  tab,
  onChange,
  approved,
  pending,
}: {
  tab: "qualified" | "review";
  onChange: (tab: "qualified" | "review") => void;
  approved: number;
  pending: number;
}) {
  const item = (value: "qualified" | "review", label: string, count: number) => (
    <button
      type="button"
      data-testid={`discovery-tab-${value}`}
      onClick={() => onChange(value)}
      className={cn(
        "rounded-full px-3 py-1 text-xs font-medium",
        tab === value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
      )}
    >
      {label} {count}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {item("qualified", "Qualificadas", approved)}
      {item("review", "Para revisar", pending)}
    </div>
  );
}
