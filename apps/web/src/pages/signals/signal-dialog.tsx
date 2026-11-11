import type { SignalConnectorId, SignalType } from "@althius/core/signal-catalog";
import {
  discoveryChoices,
  signalActivationBlock,
  signalCollector,
} from "@althius/core/signal-catalog";
import {
  Button,
  Checkbox,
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
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import type { SignalScheduleId } from "../../lib/signals/use-signal-monitors";
import { SIGNAL_SCHEDULES } from "../../lib/signals/use-signal-monitors";
import { HiddenCustomerPanel } from "./hidden-customer-panel";
import { ApifyConnection, CollectorBadges, CollectorSources } from "./signal-collector";

type Bot = { id: string; name: string };

function useScheduleLabels(): Record<SignalScheduleId, string> {
  const { t } = useLingui();
  return { "business-days": t`Every business day`, weekly: t`Every week` };
}

/** The schedule, the bot and, for a signal with kinds, which of them to watch. Remounted for each signal, so it starts clean. */
function MonitorForm({
  type,
  bots,
  onAdd,
  onClose,
}: {
  type: SignalType;
  bots: Bot[];
  onAdd: (
    botId: string,
    type: SignalType,
    schedule: SignalScheduleId,
    kindIds: string[],
  ) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const { localizeKind } = useLocalizedSignals();
  const scheduleLabels = useScheduleLabels();
  const [botId, setBotId] = useState("");
  // Every kind starts picked; unticking narrows the signal. All picked is the whole signal.
  const [picked, setPicked] = useState(() => new Set(type.kinds.map((kind) => kind.id)));
  const [schedule, setSchedule] = useState<SignalScheduleId>("business-days");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;
  if (!chosen) return null;
  const hasKinds = type.kinds.length > 0;
  const kindIds =
    picked.size === type.kinds.length
      ? []
      : type.kinds.flatMap((kind) => (picked.has(kind.id) ? [kind.id] : []));

  async function add() {
    if (!chosen || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAdd(chosen, type, schedule, kindIds);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {hasKinds ? (
        <fieldset className="flex max-h-48 flex-col gap-2 overflow-y-auto">
          <legend className="mb-1 text-xs text-muted-foreground">{t`Types`}</legend>
          {type.kinds.map((kind) => (
            <label
              key={kind.id}
              htmlFor={`kind-${kind.id}`}
              className="flex cursor-pointer items-center gap-2 text-sm"
            >
              <Checkbox
                id={`kind-${kind.id}`}
                checked={picked.has(kind.id)}
                onCheckedChange={(on) =>
                  setPicked((current) => {
                    const next = new Set(current);
                    if (on) next.add(kind.id);
                    else next.delete(kind.id);
                    return next;
                  })
                }
              />
              {localizeKind(kind).name}
            </label>
          ))}
        </fieldset>
      ) : null}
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
        <Button disabled={busy || (hasKinds && picked.size === 0)} onClick={() => void add()}>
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
            <Trans>This signal needs a data source. Connect one above to monitor it.</Trans>
          ) : (
            <Trans>This signal needs a data source.</Trans>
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
  onAdd: (
    botId: string,
    type: SignalType,
    schedule: SignalScheduleId,
    kindIds: string[],
  ) => Promise<void>;
  onConnectApify: (signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
  /** Runs the signal's monitor now; absent when it has none. */
  onDraftNow?: (() => Promise<void>) | undefined;
  onClose: () => void;
}) {
  const { localizeType } = useLocalizedSignals();
  const localized = type ? localizeType(type) : null;
  const collector = type ? signalCollector(type.id) : null;
  const block = type ? signalActivationBlock(type.id, connected) : null;
  const discovery = type
    ? discoveryChoices().find((item) => item.signal.id === type.id)
    : undefined;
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
            <DialogTitle>{localized?.name ?? type.name}</DialogTitle>
            <DialogDescription>{localized?.description ?? type.description}</DialogDescription>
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
          {discovery ? (
            <Link
              to={`/app/contas?tab=discovery&signal=${discovery.id}`}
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
