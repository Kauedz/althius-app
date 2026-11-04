import type { SignalType } from "@althius/core/signal-catalog";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import type { SignalScheduleId } from "../../lib/signals/use-signal-monitors";
import { SIGNAL_SCHEDULES } from "../../lib/signals/use-signal-monitors";

type Bot = { id: string; name: string };

function useScheduleLabels(): Record<SignalScheduleId, string> {
  const { t } = useLingui();
  return { "business-days": t`Every business day`, weekly: t`Every week` };
}

/** The schedule and the bot to watch a signal with. Remounted for each signal, so it starts clean. */
function MonitorForm({
  type,
  bots,
  onAdd,
  onClose,
}: {
  type: SignalType;
  bots: Bot[];
  onAdd: (botId: string, type: SignalType, schedule: SignalScheduleId) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const scheduleLabels = useScheduleLabels();
  const [botId, setBotId] = useState("");
  const [schedule, setSchedule] = useState<SignalScheduleId>("business-days");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;
  if (!chosen) return null;

  async function add() {
    if (!chosen || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAdd(chosen, type, schedule);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label={t`Schedule`}
          value={schedule}
          onChange={(event) => setSchedule(event.target.value as SignalScheduleId)}
        >
          {SIGNAL_SCHEDULES.map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {scheduleLabels[item.id]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {bots.length > 1 ? (
          <NativeSelect
            aria-label={t`Bot`}
            value={chosen}
            onChange={(event) => setBotId(event.target.value)}
          >
            {bots.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
        <Button disabled={busy} onClick={() => void add()}>
          <Trans>Monitor</Trans>
        </Button>
      </DialogFooter>
    </>
  );
}

/** A signal of the catalog and the way to start watching it. */
export function SignalDialog({
  type,
  bots,
  monitored,
  onAdd,
  onClose,
}: {
  type: SignalType | null;
  bots: Bot[];
  monitored: boolean;
  onAdd: (botId: string, type: SignalType, schedule: SignalScheduleId) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={type !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {type ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{type.name}</DialogTitle>
            <DialogDescription>{type.description}</DialogDescription>
          </DialogHeader>
          {monitored ? (
            <p className="text-sm text-muted-foreground">
              <Trans>Monitoring</Trans>
            </p>
          ) : (
            <MonitorForm key={type.id} type={type} bots={bots} onAdd={onAdd} onClose={onClose} />
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
