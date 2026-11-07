import type { SignalConnectorId, SignalType } from "@althius/core/signal-catalog";
import {
  signalActivationBlock,
  signalCollector,
  signalTypesToDiscover,
} from "@althius/core/signal-catalog";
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
import { Link } from "react-router-dom";
import type { SignalScheduleId } from "../../lib/signals/use-signal-monitors";
import { SIGNAL_SCHEDULES } from "../../lib/signals/use-signal-monitors";
import { HiddenCustomerPanel } from "./hidden-customer-panel";
import { ApifyConnection, CollectorBadges, CollectorSources } from "./signal-collector";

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

/** Why the signal cannot be monitored yet, and the way to unblock it when there is one. */
function ActivationBlock({
  block,
  canManage,
  onClose,
}: {
  block: NonNullable<ReturnType<typeof signalActivationBlock>>;
  canManage: boolean;
  onClose: () => void;
}) {
  const connector: SignalConnectorId | null = block.reason === "connector" ? block.connector : null;
  return (
    <>
      <p className="text-sm" data-testid="activation-block">
        {block.reason === "soon" ? (
          <Trans>Coming soon: this signal has no source to read from yet.</Trans>
        ) : connector === "apify" ? (
          canManage ? (
            <Trans>
              This signal reads sources only available through Apify. Connect Apify above to monitor
              it.
            </Trans>
          ) : (
            <Trans>This signal reads sources only available through Apify.</Trans>
          )
        ) : connector === "whatsapp-probe" ? (
          <Trans>Connect the test WhatsApp above to monitor this signal.</Trans>
        ) : (
          <Trans>Connect your CRM in Connectors to monitor this signal.</Trans>
        )}
      </p>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          <Trans>Close</Trans>
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * A signal of the catalog: what it uses and costs, and the way to start watching it. A signal that needs a
 * connection the workspace lacks, or has no source yet, cannot be turned on from here.
 */
export function SignalDialog({
  type,
  bots,
  monitored,
  connected,
  canManage,
  apifyAvailable,
  onAdd,
  onConnectApify,
  onDraftNow,
  onClose,
}: {
  type: SignalType | null;
  bots: Bot[];
  monitored: boolean;
  connected: ReadonlySet<SignalConnectorId>;
  canManage: boolean;
  /** Composio is set up here, so Apify can be connected. */
  apifyAvailable: boolean;
  onAdd: (botId: string, type: SignalType, schedule: SignalScheduleId) => Promise<void>;
  onConnectApify: (signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
  /** Runs the signal's monitor now; absent when it has none. */
  onDraftNow?: (() => Promise<void>) | undefined;
  onClose: () => void;
}) {
  const collector = type ? signalCollector(type.id) : null;
  const block = type ? signalActivationBlock(type.id, connected) : null;
  const probe = collector?.kind === "active-probe" && collector.availability !== "soon";
  const usesApify =
    collector?.availability !== "soon" &&
    Boolean(
      collector?.requiredConnectors.includes("apify") ||
        collector?.optionalConnectors.includes("apify"),
    );
  return (
    <Dialog
      open={type !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {type && collector ? (
        <DialogContent className={probe ? "max-h-[85vh] overflow-y-auto sm:max-w-xl" : undefined}>
          <DialogHeader>
            <DialogTitle>{type.name}</DialogTitle>
            <DialogDescription>{type.description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-start gap-2 [&>div]:justify-start">
            <CollectorBadges collector={collector} />
            <CollectorSources collector={collector} />
            {usesApify ? (
              <ApifyConnection
                connected={connected.has("apify")}
                available={apifyAvailable}
                canManage={canManage}
                onConnect={onConnectApify}
              />
            ) : null}
          </div>
          {probe ? <HiddenCustomerPanel onDraftNow={monitored ? onDraftNow : undefined} /> : null}
          {monitored ? (
            <p className="text-sm text-muted-foreground">
              <Trans>Monitoring</Trans>
            </p>
          ) : block ? (
            <ActivationBlock block={block} canManage={canManage} onClose={onClose} />
          ) : (
            <MonitorForm key={type.id} type={type} bots={bots} onAdd={onAdd} onClose={onClose} />
          )}
          {signalTypesToDiscover().some((item) => item.id === type.id) ? (
            <Link
              to={`/app/contas?tab=discovery&signal=${type.id}`}
              onClick={onClose}
              className="self-start text-sm underline underline-offset-3 hover:text-foreground"
            >
              <Trans>Find new companies with this signal</Trans>
            </Link>
          ) : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
