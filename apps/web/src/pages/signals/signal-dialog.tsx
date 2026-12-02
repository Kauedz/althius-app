import type { SignalConnectorId, SignalType } from "@althius/core/signal-catalog";
import { signalActivationBlock, signalCollector } from "@althius/core/signal-catalog";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { Network } from "lucide-react";
import { useState } from "react";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import type { SignalSchedule } from "../../lib/signals/signal-schedule";
import { DEFAULT_SIGNAL_SCHEDULE } from "../../lib/signals/signal-schedule";
import type { SignalSearchOptions } from "../../lib/signals/use-monitor-prompt";
import { DEFAULT_SEARCH_OPTIONS, hasSearchOptions } from "../../lib/signals/use-monitor-prompt";
import type { MonitorTargetAccount } from "../../lib/signals/use-signal-overview";
import { HiddenCustomerPanel } from "./hidden-customer-panel";
import { ApifyConnection, CollectorBadges, CollectorSources } from "./signal-collector";
import { SignalScheduleField } from "./signal-schedule-field";
import { SignalSearchOptionsField } from "./signal-search-options";

type Bot = { id: string; name: string };
type AccountScope = "all" | "selected";

/** The schedule, bot, target accounts, and signal kinds to watch. Remounted for each signal, so it starts clean. */
function MonitorForm({
  type,
  bots,
  accounts,
  allowAccountScope,
  allowAllAccounts,
  onAdd,
  onClose,
}: {
  type: SignalType;
  bots: Bot[];
  accounts: MonitorTargetAccount[];
  allowAccountScope: boolean;
  allowAllAccounts: boolean;
  onAdd: (
    botId: string,
    type: SignalType,
    schedule: SignalSchedule,
    kindIds: string[],
    selectedAccounts: MonitorTargetAccount[],
    options: SignalSearchOptions,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const { localizeKind } = useLocalizedSignals();
  const [options, setOptions] = useState<SignalSearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [botId, setBotId] = useState("");
  // Every kind starts picked; unticking narrows the signal. All picked is the whole signal.
  const [picked, setPicked] = useState(() => new Set(type.kinds.map((kind) => kind.id)));
  const [schedule, setSchedule] = useState<SignalSchedule>(DEFAULT_SIGNAL_SCHEDULE);
  const [accountScope, setAccountScope] = useState<AccountScope>(
    allowAllAccounts ? "all" : "selected",
  );
  const [accountQuery, setAccountQuery] = useState("");
  const [pickedAccountIds, setPickedAccountIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;
  if (!chosen) return null;
  const hasKinds = type.kinds.length > 0;
  const kindIds =
    picked.size === type.kinds.length
      ? []
      : type.kinds.flatMap((kind) => (picked.has(kind.id) ? [kind.id] : []));
  const canScopeAccounts = allowAccountScope && accounts.length > 0;
  const usingSpecificAccounts =
    canScopeAccounts && (!allowAllAccounts || accountScope === "selected");
  const normalizedQuery = accountQuery.trim().toLowerCase();
  const visibleAccounts = normalizedQuery
    ? accounts.filter(
        (item) =>
          item.name.toLowerCase().includes(normalizedQuery) ||
          (item.domain?.toLowerCase().includes(normalizedQuery) ?? false),
      )
    : accounts;
  const selectedAccounts = usingSpecificAccounts
    ? accounts.filter((item) => pickedAccountIds.has(item.id))
    : [];
  // One credit per account checked in a run: the most a run can cost.
  const runCredits = usingSpecificAccounts ? selectedAccounts.length : accounts.length;

  async function add() {
    if (!chosen || busy || (usingSpecificAccounts && selectedAccounts.length === 0)) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAdd(chosen, type, schedule, kindIds, selectedAccounts, options);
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
        <fieldset className="flex max-h-48 flex-col gap-2 overflow-y-auto p-1">
          <legend className="mb-1 text-xs text-muted-foreground">{t`Types`}</legend>
          {type.kinds.map((kind) => (
            <label
              key={kind.id}
              htmlFor={`kind-${kind.id}`}
              className="flex min-w-0 cursor-pointer items-center gap-2 text-sm"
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
      {hasSearchOptions(type) ? (
        <SignalSearchOptionsField value={options} onChange={setOptions} />
      ) : null}
      <SignalScheduleField value={schedule} onChange={setSchedule} />
      <div className="grid gap-2 sm:grid-cols-2">
        {bots.length > 1 ? (
          <NativeSelect
            aria-label={t`Bot`}
            value={chosen}
            className="w-full"
            onChange={(event) => setBotId(event.target.value)}
          >
            {bots.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        {canScopeAccounts && allowAllAccounts ? (
          <NativeSelect
            aria-label={t`Accounts to monitor`}
            value={accountScope}
            className="w-full"
            onChange={(event) => setAccountScope(event.target.value as AccountScope)}
          >
            <NativeSelectOption value="all">{t`All accounts`}</NativeSelectOption>
            <NativeSelectOption value="selected">{t`Specific accounts`}</NativeSelectOption>
          </NativeSelect>
        ) : null}
      </div>
      {usingSpecificAccounts ? (
        <fieldset
          data-testid="monitor-account-picker"
          className="flex flex-col gap-2 rounded-lg border border-border p-2.5"
        >
          <legend className="px-1 text-xs text-muted-foreground">{t`Select accounts`}</legend>
          {accounts.length > 5 ? (
            <Input
              value={accountQuery}
              onChange={(event) => setAccountQuery(event.target.value)}
              aria-label={t`Filter accounts`}
              placeholder={t`Filter accounts`}
              className="h-8 text-xs"
            />
          ) : null}
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto p-1">
            {visibleAccounts.length > 0 ? (
              visibleAccounts.map((item) => (
                <label
                  key={item.id}
                  htmlFor={`monitor-account-${item.id}`}
                  className="flex min-w-0 cursor-pointer items-center gap-2 text-sm"
                >
                  <Checkbox
                    id={`monitor-account-${item.id}`}
                    checked={pickedAccountIds.has(item.id)}
                    onCheckedChange={(on) =>
                      setPickedAccountIds((current) => {
                        const next = new Set(current);
                        if (on) next.add(item.id);
                        else next.delete(item.id);
                        return next;
                      })
                    }
                  />
                  <span className="truncate">{item.name}</span>
                  {item.domain ? (
                    <span className="truncate text-xs text-muted-foreground">{item.domain}</span>
                  ) : null}
                </label>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">
                <Trans>No matching accounts</Trans>
              </p>
            )}
          </div>
        </fieldset>
      ) : null}
      {runCredits > 0 ? (
        <p data-testid="signal-run-cost" className="text-xs text-muted-foreground">
          <Plural
            value={runCredits}
            one="Up to # credit each run"
            other="Up to # credits each run"
          />
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
        <Button
          disabled={
            busy ||
            (hasKinds && picked.size === 0) ||
            (usingSpecificAccounts && selectedAccounts.length === 0)
          }
          onClick={() => void add()}
        >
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
  accounts = [],
  monitored,
  hasSpecificMonitors = false,
  connected,
  canManage,
  apifyAvailable,
  onAdd,
  onConnectApify,
  onDraftNow,
  onOpenAsAutomation,
  onClose,
}: {
  type: SignalType | null;
  bots: Bot[];
  accounts?: MonitorTargetAccount[];
  monitored: boolean;
  /** True when account-scoped monitors already exist for this signal, preventing overlapping all-account routines. */
  hasSpecificMonitors?: boolean;
  connected: ReadonlySet<SignalConnectorId>;
  canManage: boolean;
  /** Composio is set up here, so Apify can be connected. */
  apifyAvailable: boolean;
  onAdd: (
    botId: string,
    type: SignalType,
    schedule: SignalSchedule,
    kindIds: string[],
    selectedAccounts: MonitorTargetAccount[],
    options: SignalSearchOptions,
  ) => Promise<void>;
  onConnectApify: (signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
  /** Runs the signal's monitor now; absent when it has none. */
  onDraftNow?: (() => Promise<void>) | undefined;
  /** Creates a visual automation flow triggered by this signal and opens it in the Canvas. */
  onOpenAsAutomation?: ((type: SignalType) => Promise<void>) | undefined;
  onClose: () => void;
}) {
  const { localizeType } = useLocalizedSignals();
  const [openingAutomation, setOpeningAutomation] = useState(false);
  const localized = type ? localizeType(type) : null;
  const collector = type ? signalCollector(type.id) : null;
  const block = type ? signalActivationBlock(type.id, connected) : null;
  const probe = collector?.kind === "active-probe" && collector.availability !== "soon";
  const usesApify =
    collector?.availability !== "soon" &&
    Boolean(
      collector?.requiredConnectors.includes("apify") ||
        collector?.optionalConnectors.includes("apify"),
    );

  async function openAsAutomation() {
    if (!type || !onOpenAsAutomation || openingAutomation) return;
    setOpeningAutomation(true);
    try {
      await onOpenAsAutomation(type);
      onClose();
    } finally {
      setOpeningAutomation(false);
    }
  }

  return (
    <Dialog
      open={type !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {type && collector ? (
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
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
          {probe ? <HiddenCustomerPanel onDraftNow={onDraftNow} /> : null}
          {monitored ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                <Trans>Monitoring</Trans>
              </p>
              {onOpenAsAutomation ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={openingAutomation}
                  data-testid="signal-open-as-automation"
                  onClick={() => void openAsAutomation()}
                  className="gap-1.5 rounded-full"
                >
                  <Network className="size-3.5" aria-hidden="true" />
                  <Trans>Open as Automation</Trans>
                </Button>
              ) : null}
            </div>
          ) : block ? (
            <ActivationBlock block={block} canManage={canManage} onClose={onClose} />
          ) : (
            <>
              <MonitorForm
                key={type.id}
                type={type}
                bots={bots}
                accounts={accounts}
                allowAccountScope={collector.kind !== "active-probe"}
                allowAllAccounts={!hasSpecificMonitors}
                onAdd={onAdd}
                onClose={onClose}
              />
              {onOpenAsAutomation ? (
                <div className="flex justify-start border-t border-border/60 pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={openingAutomation}
                    data-testid="signal-open-as-automation"
                    onClick={() => void openAsAutomation()}
                    className="gap-1.5 rounded-full text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Network className="size-3.5" aria-hidden="true" />
                    <Trans>Open as Automation</Trans>
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
