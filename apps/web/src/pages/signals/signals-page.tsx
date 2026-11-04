import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES } from "@althius/core/signal-catalog";
import { buttonVariants, cn, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useSignalMonitors } from "../../lib/signals/use-signal-monitors";
import { useSignalOverview } from "../../lib/signals/use-signal-overview";
import { MySignals } from "./my-signals";
import { SignalCard } from "./signal-card";
import { SignalDialog } from "./signal-dialog";
import { SignalOfTheWeek } from "./signal-of-the-week";
import { SignalShelf } from "./signal-shelf";
import { forYourNiche, mostActive, signalOfTheWeek } from "./signal-shelves";
import { WhenNear } from "./when-near";

/** What the bot is asked to do each time the monitor runs. */
function useMonitorPrompt() {
  const { t } = useLingui();
  return (type: SignalType) =>
    [
      t`Monitor this buying signal for the accounts in my account list: ${type.name}. ${type.description}`,
      t`Go through the accounts with account_list, check whether the signal happened since the last run, and record each new one with signal_add (accountId, a short phrase, the source). Skip what is already recorded, and tell me how many you recorded.`,
    ].join("\n\n");
}

/** The signals the bots can watch for, on shelves, and the ones they already do. */
export function SignalsPage() {
  const { t } = useLingui();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const { detections, hotAccounts, activeSequences } = useSignalOverview();
  const monitorPrompt = useMonitorPrompt();
  const [niche, setNiche] = useState("");
  const [opened, setOpened] = useState<SignalType | null>(null);

  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));
  const activeOf = (type: SignalType) =>
    monitors.filter((monitor) => monitor.name === type.name && monitor.active).length;
  const week = signalOfTheWeek(SIGNAL_TYPES, monitoredNames, new Date());
  const active = mostActive(SIGNAL_TYPES, monitors);
  const narrowed = SIGNAL_TYPES.filter((type) => !niche || type.nicheIds.includes(niche));

  const cards = (types: SignalType[]) =>
    types.map((type) => (
      <SignalCard
        key={type.id}
        type={type}
        active={activeOf(type)}
        onOpen={setOpened}
        className="w-60 shrink-0 sm:w-64"
      />
    ));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-auto px-6 pb-6">
      {week ? (
        <SignalOfTheWeek
          type={week}
          active={activeOf(week)}
          detections={detections}
          onOpen={setOpened}
        />
      ) : null}
      <MySignals
        monitors={monitors}
        hotAccounts={hotAccounts}
        activeSequences={activeSequences}
        onToggle={setActive}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <NativeSelect
          aria-label={t`Niche`}
          value={niche}
          onChange={(event) => setNiche(event.target.value)}
        >
          <NativeSelectOption value="">{t`All niches`}</NativeSelectOption>
          {SIGNAL_NICHES.map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {item.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {bots[0] ? (
          <Link
            to={`/app/${bots[0].id}`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            {t`Describe a signal`}
          </Link>
        ) : null}
      </div>
      <SignalShelf id="niche" title={t`For your niche`}>
        {cards(forYourNiche(SIGNAL_TYPES, niche))}
      </SignalShelf>
      {active.length > 0 ? (
        <SignalShelf id="most-active" title={t`Most active`}>
          {cards(active)}
        </SignalShelf>
      ) : null}
      {SIGNAL_FAMILIES.map((family) => {
        const inFamily = narrowed.filter((type) => type.familyId === family.id);
        return inFamily.length > 0 ? (
          <WhenNear key={family.id}>
            <SignalShelf id={`family-${family.id}`} title={family.name}>
              {cards(inFamily)}
            </SignalShelf>
          </WhenNear>
        ) : null;
      })}
      <SignalDialog
        type={opened}
        bots={bots}
        monitored={opened ? monitoredNames.has(opened.name) : false}
        onAdd={(botId, selected, schedule) =>
          add({ botId, name: selected.name, prompt: monitorPrompt(selected), schedule })
        }
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
