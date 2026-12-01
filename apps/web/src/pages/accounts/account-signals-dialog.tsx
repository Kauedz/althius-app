import { signalCollector } from "@althius/core/signal-catalog";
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
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import type { SignalSchedule } from "../../lib/signals/signal-schedule";
import { DEFAULT_SIGNAL_SCHEDULE } from "../../lib/signals/signal-schedule";
import type { SignalSearchOptions } from "../../lib/signals/use-monitor-prompt";
import {
  DEFAULT_SEARCH_OPTIONS,
  hasSearchOptions,
  useMonitorPrompt,
} from "../../lib/signals/use-monitor-prompt";
import { visibleSignalTypes } from "../../lib/signals/visible-signals";
import { SignalScheduleField } from "../signals/signal-schedule-field";
import { SignalSearchOptionsField } from "../signals/signal-search-options";
import type { ActionBot } from "./account-actions";

/** The signals of the catalog a bot can check on an account: not the hidden-customer test, nor what is not built yet. */
function checkableSignals() {
  return visibleSignalTypes().filter((type) => {
    const collector = signalCollector(type.id);
    return collector.kind !== "active-probe" && collector.availability !== "soon";
  });
}

/**
 * What to look for on one account: the signals of the catalog to choose from, then to search now or to repeat on a
 * schedule. The bot does the searching either way, and a run costs one credit however many signals it checks.
 */
export function AccountSignalsDialog({
  open,
  account,
  bots,
  onAsk,
  onSchedule,
  onClose,
}: {
  open: boolean;
  account: { id: string; name: string; domain: string | null };
  bots: ActionBot[];
  /** Asks the bot to search now. */
  onAsk: (botId: string, text: string, agentContext?: string) => Promise<void>;
  /** Puts the search on the bot's routines; absent when this screen cannot schedule. */
  onSchedule?:
    | ((input: {
        botId: string;
        name: string;
        prompt: string;
        agentContext: string;
        schedule: SignalSchedule;
      }) => Promise<void>)
    | undefined;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const { localizeType } = useLocalizedSignals();
  const monitorPrompt = useMonitorPrompt();
  const types = checkableSignals();
  const [picked, setPicked] = useState(() => new Set(types.map((type) => type.id)));
  const [options, setOptions] = useState<SignalSearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [scheduling, setScheduling] = useState(false);
  const [schedule, setSchedule] = useState<SignalSchedule>(DEFAULT_SIGNAL_SCHEDULE);
  const [botId, setBotId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;
  const selected = types.filter((type) => picked.has(type.id));

  async function go(action: (prompt: { text: string; agentContext: string }) => Promise<void>) {
    if (!chosen || busy || selected.length === 0) return;
    setBusy(true);
    setFailed(false);
    try {
      if (selected.length === 1) {
        const single = monitorPrompt(selected[0]!, [], [account], options);
        await action(single);
      } else {
        const signalNames = selected.map((type) => localizeType(type).name);
        const typeIds = selected.map((type) => type.id);
        const role = options.role.trim().slice(0, 120);
        const windowDaysMap: Record<string, number> = {
          "24h": 1,
          "48h": 2,
          "72h": 3,
          "7d": 7,
          "30d": 30,
        };
        const windowDays = windowDaysMap[options.window];
        const batchArgs: Record<string, unknown> = {
          accountId: account.id,
          typeIds,
          ...(windowDays ? { windowDays } : {}),
          ...(role ? { topic: role } : {}),
        };
        const text = t`Check ${selected.length} signals for ${account.name}: ${signalNames.join(", ")}.`;
        const agentContext = [
          `Signal batch request for accountId="${account.id}" (name="${account.name}"${account.domain ? `, domain="${account.domain}"` : ""}).`,
          `Call signal_run_batch ONCE with ${JSON.stringify(batchArgs)} instead of running signals one by one or searching the web blindly.`,
          "Record every real, recent signal with signal_add, then answer with the 5-section report: Resultado, O que foi checado, Por que descartado/vazio, O que apareceu de útil mesmo assim, e Próximo passo.",
        ].join("\n");
        await action({ text, agentContext });
      }
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{t`Signals for ${account.name}`}</DialogTitle>
          <DialogDescription>
            <Trans>Each run costs 1 credit, however many signals it checks.</Trans>
          </DialogDescription>
        </DialogHeader>
        <fieldset className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          <legend className="sr-only">{t`Signals`}</legend>
          {types.map((type) => (
            <label
              key={type.id}
              htmlFor={`account-signal-${type.id}`}
              className="flex cursor-pointer items-center gap-2 text-sm"
            >
              <Checkbox
                id={`account-signal-${type.id}`}
                checked={picked.has(type.id)}
                onCheckedChange={(on) =>
                  setPicked((current) => {
                    const next = new Set(current);
                    if (on) next.add(type.id);
                    else next.delete(type.id);
                    return next;
                  })
                }
              />
              {localizeType(type).name}
            </label>
          ))}
        </fieldset>
        {selected.some(hasSearchOptions) ? (
          <SignalSearchOptionsField value={options} onChange={setOptions} />
        ) : null}
        {bots.length > 1 ? (
          <NativeSelect
            aria-label={t`Bot`}
            className="w-full"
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
        {scheduling ? <SignalScheduleField value={schedule} onChange={setSchedule} /> : null}
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do it. Try again.</Trans>
          </p>
        ) : null}
        <DialogFooter>
          {onSchedule && !scheduling ? (
            <Button variant="outline" onClick={() => setScheduling(true)}>
              <Trans>Schedule it</Trans>
            </Button>
          ) : null}
          {scheduling && onSchedule ? (
            <Button
              disabled={busy || selected.length === 0 || !chosen}
              onClick={() =>
                void go((prompt) =>
                  onSchedule({
                    botId: chosen ?? "",
                    name: account.name,
                    prompt: prompt.text,
                    agentContext: prompt.agentContext,
                    schedule,
                  }),
                )
              }
            >
              <Trans>Schedule the search</Trans>
            </Button>
          ) : (
            <Button
              disabled={busy || selected.length === 0 || !chosen}
              onClick={() =>
                void go((prompt) => onAsk(chosen ?? "", prompt.text, prompt.agentContext))
              }
            >
              <Trans>Search now</Trans>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
