import type { SpaceRoutineSummary } from "@althius/contracts";
import { BotAvatar, Button, Switch } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CalendarClock, Pencil } from "lucide-react";

type Tone = "success" | "danger" | "info" | "muted";

const TONE_CLASS: Record<Tone, string> = {
  success: "bg-success/12 text-success ring-success/25",
  danger: "bg-destructive/10 text-destructive ring-destructive/25",
  info: "bg-primary/10 text-primary ring-primary/25",
  muted: "bg-foreground/[0.05] text-muted-foreground ring-border",
};

/** The last run's outcome as a small pt-BR badge instead of the raw status ("completed", "failed"). */
export function useRunStatusLabel() {
  const { t } = useLingui();
  return (status: string | null): { label: string; tone: Tone } => {
    switch (status) {
      case "completed":
        return { label: t`Completed`, tone: "success" };
      case "failed":
        return { label: t`Failed`, tone: "danger" };
      case "cancelled":
        return { label: t`Cancelled`, tone: "muted" };
      case "running":
      case "leased":
        return { label: t`Running`, tone: "info" };
      case "queued":
        return { label: t`Queued`, tone: "info" };
      case "waiting_input":
      case "waiting_takeover":
        return { label: t`Waiting for you`, tone: "info" };
      case null:
      case undefined:
        return { label: t`Never ran`, tone: "muted" };
      default:
        return { label: status, tone: "muted" };
    }
  };
}

/**
 * One automation as a left-aligned row: bot avatar, name and human schedule, next run, last result,
 * and the on/off switch with edit at the end (OpenMausBot list row).
 */
export function AutomationRow({
  routine,
  schedule,
  nextRun,
  toggling,
  onToggle,
  onEdit,
}: {
  routine: SpaceRoutineSummary;
  schedule: string;
  nextRun: string;
  toggling: boolean;
  onToggle: (checked: boolean) => void;
  onEdit: () => void;
}) {
  const { t } = useLingui();
  const statusLabel = useRunStatusLabel();
  const status = statusLabel(routine.lastRunStatus);
  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-foreground/[0.025] md:grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1fr)_auto_auto]"
      data-testid="automation-row"
    >
      <BotAvatar color={routine.botColor} identity={routine.botId} size={32} />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[14px] font-medium text-foreground" dir="auto">
            {routine.name}
          </span>
          {routine.active ? null : (
            <span className="shrink-0 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground">
              <Trans>Paused</Trans>
            </span>
          )}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <span className="truncate">{routine.botName}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate first-letter:uppercase">{schedule}</span>
        </div>
      </div>
      <div className="hidden min-w-0 flex-col gap-0.5 text-[12.5px] md:flex">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <CalendarClock size={13} strokeWidth={1.7} aria-hidden="true" />
          <Trans>Next run</Trans>
        </span>
        <span className="truncate tabular-nums text-foreground/85">
          {routine.active ? nextRun : "—"}
        </span>
      </div>
      <span
        className={`hidden justify-self-start rounded-full px-2.5 py-0.5 text-[12px] font-medium ring-1 ring-inset md:inline-flex ${TONE_CLASS[status.tone]}`}
        data-testid="automation-last-result"
        title={t`Last result`}
      >
        {status.label}
      </span>
      <div className="flex items-center gap-2 justify-self-end">
        <Switch
          checked={routine.active}
          disabled={toggling || routine.editable === false}
          aria-label={t`Toggle ${routine.name}`}
          onCheckedChange={onToggle}
        />
        <Button
          size="icon-sm"
          variant="ghost"
          className="rounded-lg"
          aria-label={t`Edit ${routine.name}`}
          disabled={routine.editable === false}
          onClick={onEdit}
        >
          <Pencil size={14} aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
