import type { SignalType } from "@althius/core/signal-catalog";
import {
  SIGNAL_FAMILIES,
  signalCollector,
  signalTypesToFollow,
} from "@althius/core/signal-catalog";
import { buttonVariants, cn, Tabs, TabsList, TabsTrigger } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../../lib/rpc";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { useSignalMonitors } from "../../lib/signals/use-signal-monitors";
import { useSignalOverview } from "../../lib/signals/use-signal-overview";
import { useSignalConnections } from "../../lib/signals/use-signal-setup";
import { MySignals } from "./my-signals";
import { ProspectingSignals } from "./prospecting-signals";
import { SignalCard } from "./signal-card";
import { SignalDialog } from "./signal-dialog";
import { SignalShelf } from "./signal-shelf";
import { WhenNear } from "./when-near";

/**
 * What the bot is asked to do each time the monitor runs. Visible text stays natural; tool ids and field names
 * go only in agentContext for the model.
 */
function useMonitorPrompt() {
  const { t } = useLingui();
  const { localizeType } = useLocalizedSignals();
  return (type: SignalType, kindIds: readonly string[]) => {
    const loc = localizeType(type);
    const intro = t`Monitor this buying signal for the accounts in my account list: ${loc.name}. ${loc.description}`;
    const collector = signalCollector(type.id);
    if (collector.kind === "active-probe") {
      return {
        text: [
          intro,
          t`Score the pending WhatsApp tests: mark replies that look like a bot or auto-responder (instant generic greeting, a "digite 1" menu, canned text, nothing about what was asked, repeated templates) and what gave it away, whether a reply used the specifics of the question, the quality of the answer from 1 to 5, whether the answer was conversive (it asked about the need or offered a quote, a visit or a next step) or only simple, and a one-line summary. A bot answering, a slow human or a generic answer make the company a good prospect: say so in the summary.`,
          t`Then, within what is left this month, draft one short natural WhatsApp test per account in Portuguese that a real customer of that company would send about its product or service. Never mention Althius or sales. Numbers without WhatsApp are skipped for free. A person approves each test before it is sent, so tell me how many drafts are waiting and how many numbers had no WhatsApp.`,
        ].join("\n\n"),
        agentContext: [
          "First call probe_pending and score each test with probe_score using the fields above.",
          "Then call probe_candidates and draft each test with probe_propose.",
        ].join("\n"),
      };
    }
    if (collector.sources.length > 0) {
      const typeIds = (kindIds.length > 0 ? kindIds : [type.id]).map((id) => `"${id}"`).join(", ");
      return {
        text: [
          intro,
          t`Go through the accounts in my list. For each one, collect evidence for this signal (add its LinkedIn, Instagram or Facebook when you know them). Record only what really shows this signal since the last run, and tell me how many you recorded.`,
        ].join("\n\n"),
        agentContext: [
          "Go through the accounts with account_list.",
          `For each one, call signal_collect once for each typeId in ${typeIds} with the accountId (add its LinkedIn, Instagram or Facebook when you know them).`,
          "Read the evidence it returns and record with signal_add only what really shows this signal since the last run, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey.",
        ].join("\n"),
      };
    }
    return {
      text: [
        intro,
        t`Go through the accounts in my list, check whether the signal happened since the last run, and record each new one with a short phrase and its source. Skip what is already recorded, and tell me how many you recorded.`,
      ].join("\n\n"),
      agentContext: [
        "Go through the accounts with account_list.",
        "Record each new signal with signal_add (accountId, a short phrase, the source). Skip what is already recorded.",
      ].join("\n"),
    };
  };
}

/** The signals the bots can watch for, on shelves, and the ones they already do. */
export function SignalsPage() {
  const { t } = useLingui();
  const { localizeFamily, localizeType } = useLocalizedSignals();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const { hotAccounts, activeSequences } = useSignalOverview();
  const monitorPrompt = useMonitorPrompt();
  const connections = useSignalConnections();
  // Monitoring watches the accounts the workspace has; prospecting finds companies it does not have yet.
  const [view, setView] = useState<"monitoring" | "prospecting">("monitoring");
  const [opened, setOpened] = useState<SignalType | null>(null);

  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));
  const activeOf = (type: SignalType) => {
    const locName = localizeType(type).name;
    return monitors.filter(
      (monitor) => (monitor.name === type.name || monitor.name === locName) && monitor.active,
    ).length;
  };
  const monitorOf = (type: SignalType) => {
    const locName = localizeType(type).name;
    return monitors.find((monitor) => monitor.name === type.name || monitor.name === locName);
  };
  const openedMonitor = opened ? monitorOf(opened) : undefined;
  const followed = signalTypesToFollow();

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
      <Tabs value={view} onValueChange={(next) => setView(next as typeof view)}>
        <TabsList variant="line">
          <TabsTrigger value="monitoring">{t`Account monitoring`}</TabsTrigger>
          <TabsTrigger value="prospecting">{t`Prospecting`}</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "prospecting" ? <ProspectingSignals /> : null}
      {view === "monitoring" ? (
        <>
          <MySignals
            monitors={monitors}
            hotAccounts={hotAccounts}
            activeSequences={activeSequences}
            onToggle={setActive}
          />
          {bots[0] ? (
            <div className="flex justify-end">
              <Link
                to={`/app/${bots[0].id}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                {t`Describe a signal`}
              </Link>
            </div>
          ) : null}
          {SIGNAL_FAMILIES.map((family) => {
            const inFamily = followed.filter((type) => type.familyId === family.id);
            return inFamily.length > 0 ? (
              <WhenNear key={family.id}>
                <SignalShelf id={`family-${family.id}`} title={localizeFamily(family).name}>
                  {cards(inFamily)}
                </SignalShelf>
              </WhenNear>
            ) : null;
          })}
        </>
      ) : null}
      <SignalDialog
        type={opened}
        bots={bots}
        monitored={opened ? monitoredNames.has(opened.name) : false}
        connected={connections.connected}
        canManage={connections.canManage}
        apifyAvailable={connections.apifyAvailable}
        onAdd={(botId, selected, schedule, kindIds) => {
          const { text: prompt, agentContext } = monitorPrompt(selected, kindIds);
          return add({ botId, name: selected.name, prompt, agentContext, schedule });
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
