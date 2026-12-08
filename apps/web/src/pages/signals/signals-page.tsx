import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_FAMILIES } from "@althius/core/signal-catalog";
import { useLingui } from "@lingui/react/macro";
import { useState, useSyncExternalStore } from "react";
import { getAutomationsPageEnabled, subscribeAutomationsPageEnabled } from "../../lib/bootstrap";
import { rpc } from "../../lib/rpc";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { useMonitorPrompt } from "../../lib/signals/use-monitor-prompt";
import { useSignalMonitors } from "../../lib/signals/use-signal-monitors";
import { useSignalOverview } from "../../lib/signals/use-signal-overview";
import { useSignalConnections } from "../../lib/signals/use-signal-setup";
import { hiddenSignalTypes, visibleSignalTypes } from "../../lib/signals/visible-signals";
import { MySignals } from "./my-signals";
import { SignalCard } from "./signal-card";
import { SignalDialog } from "./signal-dialog";
import { SignalFamilySection } from "./signal-family-section";
import { WhenNear } from "./when-near";

/** The signals the bots can watch for, by family, and the ones they already do. */
export function SignalsPage() {
  const { t } = useLingui();
  const { localizeFamily, localizeType } = useLocalizedSignals();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const { hotAccounts, activeSequences, accounts } = useSignalOverview();
  const monitorPrompt = useMonitorPrompt();
  const connections = useSignalConnections();
  const automationsEnabled = useSyncExternalStore(
    subscribeAutomationsPageEnabled,
    getAutomationsPageEnabled,
    () => false,
  );
  const [opened, setOpened] = useState<SignalType | null>(null);

  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));
  const matchesType = (monitorName: string, type: SignalType) => {
    const locName = localizeType(type).name;
    return (
      monitorName === type.name ||
      monitorName === locName ||
      monitorName.startsWith(`${type.name} · `) ||
      monitorName.startsWith(`${locName} · `)
    );
  };
  const activeOf = (type: SignalType) =>
    monitors.filter((monitor) => matchesType(monitor.name, type) && monitor.active).length;
  const monitorOf = (type: SignalType) =>
    monitors.find((monitor) => matchesType(monitor.name, type));
  const openedMonitor = opened ? monitorOf(opened) : undefined;
  const followed = visibleSignalTypes();
  // Runs made for a hidden signal keep running, but stay out of the list.
  const hidden = hiddenSignalTypes();
  const shownMonitors = monitors.filter(
    (monitor) => !hidden.some((type) => matchesType(monitor.name, type)),
  );

  const cards = (types: SignalType[]) =>
    types.map((type) => (
      <SignalCard key={type.id} type={type} active={activeOf(type)} onOpen={setOpened} />
    ));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-10 overflow-auto px-6 pb-10">
      <header>
        {/* The brand phrase, never translated (Manual v2.0, cap. 03). Only ANTES. carries the
            gradient — one keyword per piece — and the fillet opens the section below. */}
        <h1 className="text-[32px] leading-[1.1]">
          TODA VENDA COMEÇA{" "}
          <span className="bg-al-gradient bg-clip-text text-transparent">ANTES.</span>
        </h1>
        <hr aria-hidden="true" className="mt-4 h-0.5 border-0 bg-al-gradient" />
      </header>
      <MySignals
        monitors={shownMonitors}
        hotAccounts={hotAccounts}
        activeSequences={activeSequences}
        onToggle={setActive}
        onRunNow={async (routineId) => {
          await rpc.routines.testRun({ routineId });
        }}
        automationsHref={automationsEnabled ? "/app/automations" : undefined}
      />
      {SIGNAL_FAMILIES.map((family) => {
        const inFamily = followed.filter((type) => type.familyId === family.id);
        return inFamily.length > 0 ? (
          <WhenNear key={family.id}>
            <SignalFamilySection
              id={`family-${family.id}`}
              familyId={family.id}
              title={localizeFamily(family).name}
              count={inFamily.length}
            >
              {cards(inFamily)}
            </SignalFamilySection>
          </WhenNear>
        ) : null;
      })}
      <SignalDialog
        type={opened}
        bots={bots}
        accounts={accounts}
        monitored={
          opened
            ? monitoredNames.has(opened.name) || monitoredNames.has(localizeType(opened).name)
            : false
        }
        hasSpecificMonitors={opened ? monitors.some((m) => matchesType(m.name, opened)) : false}
        connected={connections.connected}
        canManage={connections.canManage}
        apifyAvailable={connections.apifyAvailable}
        onAdd={(botId, selected, schedule, kindIds, selectedAccounts, options) => {
          const { text: prompt, agentContext } = monitorPrompt(
            selected,
            kindIds,
            selectedAccounts,
            options,
          );
          const [only] = selectedAccounts;
          const name =
            selectedAccounts.length === 1 && only
              ? `${selected.name} · ${only.name}`
              : selectedAccounts.length > 1
                ? t`${selected.name} · ${selectedAccounts.length} accounts`
                : selected.name;
          return add({ botId, name, prompt, agentContext, schedule });
        }}
        onConnectApify={connections.connectApify}
        onDraftNow={
          openedMonitor
            ? async () => {
                await rpc.routines.testRun({ routineId: openedMonitor.routineId });
              }
            : undefined
        }
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
